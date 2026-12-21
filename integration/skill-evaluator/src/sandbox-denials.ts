// What an agent's sandbox refused its shell commands, each by the line of its output that says so and the command it
// was in. A refusal in the project's tests or type check means they couldn't run, so the run's results don't show what
// the agent could do; any other, such as of a mock server the agent wrote to /tmp, is the agent's own business, and
// is only named, and saved with the run's results, for its scoring.
import { posix } from 'node:path';

import { ALLOWED_HOSTS } from './agents/agent.ts';
import { redact } from './redaction.ts';
import { ShellCommand } from './shell-command.ts';

/** One command of a shell call: its name, its arguments, the files its redirections name, and all its words */
type Command = { name: string, args: readonly string[], targets: readonly string[], words: readonly string[] };

/** The project's type checker and test runner, as its scripts and the harness's checks run them */
const CHECKERS = new Set([ 'tsc', 'mocha' ]);

/** The scripts that run the project's tests or type check, such as `test`, `test:unit` or `typecheck` */
const CHECK_SCRIPT = /^(?:test(?::.*)?|type-?check(?::.*)?|check-?types|tsc)$/;

/** The options that take a value, which isn't a command or a script, of each command that runs others */
const OPTIONS_WITH_VALUES: Readonly<Record<string, ReadonlySet<string>>> = {
    npm: new Set([ '--prefix', '-w', '--workspace', '--loglevel', '--registry', '--userconfig' ]),
    pnpm: new Set([ '--filter', '-F', '-C', '--dir', '--loglevel', '--registry' ]),
    yarn: new Set([ '--cwd' ]),
    bun: new Set([ '--cwd', '--filter' ]),
    npx: new Set([ '-p', '--package', '--registry' ]),
    pnpx: new Set([ '--package' ]),
    bunx: new Set([ '--package' ]),
    node: new Set([ '--import', '-r', '--require', '--loader', '--experimental-loader', '-C', '--conditions' ]),
};

/** The arguments of the command `name` that aren't options, nor an option's value, each with where it is */
function operands(name: string, args: readonly string[]): Array<{ word: string, at: number }> {
    const withValues = OPTIONS_WITH_VALUES[name] ?? new Set();
    const found: Array<{ word: string, at: number }> = [];
    for (let index = 0; index < args.length; index++) {
        if (withValues.has(args[index])) {
            index++;
        }
        else if (! args[index].startsWith('-')) {
            found.push({ word: args[index], at: index });
        }
    }
    return found;
}

/** A command, by the name of its executable, a path's last part, and its arguments */
const commandOf = (name: string, args: readonly string[]): Command => ({ name: name.split('/').at(-1)!, args, targets: [], words: [ name, ...args ] });

/** The command the words from `at` in `args` run, as a runner, such as npx, runs it */
const runFrom = (args: readonly string[], at: number) => commandOf(args[at], args.slice(at + 1));

/** The shells, whose -c, alone or with other flags, such as -lc, runs a script */
const SHELLS = new Set([ 'sh', 'bash', 'zsh' ]);

/** The script a shell runs with -c, if it's one */
function scriptOf(command: Command): string | undefined {
    const flag = command.args.findIndex(arg => /^-[a-z]*c[a-z]*$/.test(arg));
    return SHELLS.has(command.name) && flag !== -1 ? command.args[flag + 1] : undefined;
}

/** What a command can run: the project's tests, or its tests or type check, by the commands and scripts that do */
interface Checks {
    /** The commands that run them themselves, such as mocha */
    readonly checkers: ReadonlySet<string>;
    /** The package scripts that run them, such as `test` or `typecheck` */
    readonly scripts: RegExp;
    /** The scripts node runs that run them, such as node_modules/.bin/mocha */
    readonly nodeScripts: RegExp;
}

/** The project's tests, which reach the local API server */
const TESTS: Checks = { checkers: new Set([ 'mocha' ]), scripts: /^test(?::.*)?$/, nodeScripts: /^_?mocha(?:\.[cm]?js)?$/ };

/** The project's tests or type check, either of which a refusal can keep from running */
const TESTS_OR_TYPE_CHECK: Checks = { checkers: CHECKERS, scripts: CHECK_SCRIPT, nodeScripts: /^(?:tsc|_?mocha)(?:\.[cm]?js)?$/ };

/**
 * The ways a command can run the project's checks, each by the commands it's run as, and whether it runs them with
 * its arguments, which may name another command, run in its turn
 */
const RUNNERS: ReadonlyArray<{ names: ReadonlySet<string>, runsChecks(name: string, args: readonly string[], checks: Checks): boolean }> = [
    // a command run with variables set, as the project's test script runs mocha
    { names: new Set([ 'cross-env' ]), runsChecks: (_, args, checks) => {
        const at = args.findIndex(arg => ! /^\w+=/.test(arg));
        return at !== -1 && runs(runFrom(args, at), checks);
    } },
    // a package's command, as npx tsc runs it
    { names: new Set([ 'npx', 'pnpx', 'bunx' ]), runsChecks: (name, args, checks) => {
        const [ first ] = operands(name, args);
        return first !== undefined && runs(runFrom(args, first.at), checks);
    } },
    // a script node runs, as node node_modules/.bin/mocha, or node_modules/mocha/bin/mocha.js, does, but not code it's
    // given with -e or -p, whose arguments are the code's
    { names: new Set([ 'node' ]), runsChecks: (name, args, checks) => {
        const [ script ] = operands(name, args);
        // node's own options, before the script, which may evaluate code, or only check the script's syntax, rather than
        // run it; the script's, such as tsc's -p, come after it
        const evaluates = args.slice(0, script?.at ?? args.length).some(arg => /^(?:--eval|--print|--check)(?:=|$)|^-[a-z]*[epc][a-z]*$/.test(arg));
        return ! evaluates && script !== undefined && checks.nodeScripts.test(script.word.split('/').at(-1)!);
    } },
    // a package manager's test script, or another that tests or type checks, or its run of a package's command
    { names: new Set([ 'npm', 'pnpm', 'yarn', 'bun' ]), runsChecks: (name, args, checks) => {
        const found = operands(name, args);
        // yarn workspace <name> <command> runs the command in a workspace
        const [ first, second ] = name === 'yarn' && found[0]?.word === 'workspace' ? found.slice(2) : found;
        return [ 'test', 't', 'tst' ].includes(first?.word ?? '')
            || ([ 'run', 'run-script' ].includes(first?.word ?? '') && checks.scripts.test(second?.word ?? ''))
            || ([ 'exec', 'dlx', 'x' ].includes(first?.word ?? '') && second !== undefined && runs(runFrom(args, second.at), checks))
            || checks.checkers.has(first?.word ?? '');
    } },
];

/** Whether a command runs `checks` */
function runs(command: Command, checks: Checks): boolean {
    return checks.checkers.has(command.name) || RUNNERS.some(runner => runner.names.has(command.name) && runner.runsChecks(command.name, command.args, checks));
}

/** Whether a command runs the project's tests or type check */
function runsChecks(command: Command): boolean {
    return runs(command, TESTS_OR_TYPE_CHECK);
}

/**
 * Whether a shell call runs the project's tests, as the refusals of its tests or type check are told by, but not its
 * type check alone, which reaches no server
 */
export function runsTheTests(command: string): boolean {
    return commandsOf(command).some(each => runs(each, TESTS));
}

/** The commands of a shell call, and those a shell runs with -c in it, so that a refusal in a script is told apart as one at the top is */
function commandsOf(text: string): Command[] {
    return ShellCommand.parse(text).commands().flatMap(command => {
        const script = scriptOf(command);
        return script === undefined ? [ command ] : [ command, ...commandsOf(script) ];
    });
}

/**
 * `line` without its URLs, such as the local API server's, whose slashes aren't a path's, but a file's. A URL's scheme
 * is looked for only at the start of a word, so that a long line of words joined by dots takes no longer than reading it
 */
const withoutUrls = (line: string) => line.replaceAll(/(?<![\w+.-])(?!file:)[a-z][\w+.-]*:\/\/[^\s'"`]*/gi, ' ');

/** The absolute paths a line names, as a shell's or node's message quotes them, or puts them after a space or a colon, but its URLs */
export const pathsIn = (line: string) => [ ...withoutUrls(line).matchAll(/(?:^|[\s'"`(=:])(\/[^\s'"`:,)]+)/g) ].map(([ , path ]) => path);

/**
 * The paths a line says were refused, as the shell, node, npm, git and python say it: the path before
 * `: operation not permitted`, quoted or not, and with an error code or not, as ls's `/x: Operation not permitted` and
 * tsc's `'/x': EPERM: operation not permitted` have it, or after it, as zsh's
 * `operation not permitted: /x`, python's `Operation not permitted: '/x'` and node's
 * `EPERM: operation not permitted, open '/x'` have it, rather than any path the line happens to name, such as a test's
 * route in its title
 */
const refusedPathsIn = (line: string) => {
    const rest = withoutUrls(line);
    // each path pathsIn finds, whose matches don't overlap, followed by the reason, looked for where the path ends, so
    // that a long line of paths takes no longer than reading it, as one pattern for both, retried at each, would
    const before = [ ...rest.matchAll(/(?:^|[\s'"`(=:])(\/[^\s'"`:,)]+)/g) ].flatMap(match => {
        const reason = /['"]?:\s*(?:E[A-Z]+:\s*)?operation not permitted/iy;
        reason.lastIndex = match.index + match[0].length;
        return reason.test(rest) ? [ match[1] ] : [];
    });
    const after = [ ...rest.matchAll(/operation not permitted(?::|,\s*\w+)\s*['"]?(\/[^\s'"`:,)]+)/gi) ].map(([ , path ]) => path);
    return [ ...before, ...after ];
};

/**
 * The commands that only say where, or with what, the commands after them work, such as cd and export, whose words
 * name what the tests use, not what was refused of them
 */
const SETTINGS = new Set([ 'cd', 'pushd', 'popd', 'export', 'declare', 'typeset', 'set', 'unset', 'source', '.' ]);

/** The commands that move to the directory they name, where the commands after them run */
const MOVES = new Set([ 'cd', 'pushd', 'popd' ]);

/** The commands that make the directories or files they name, so that a refusal of something in one is theirs */
const WRITERS = new Set([ 'mkdir', 'cp', 'mv', 'touch', 'tee', 'install', 'ln', 'rsync' ]);

/** Whether `path` is `directory`, or is in it */
const isIn = (path: string, directory: string) => path === directory || path.startsWith(directory.endsWith('/') ? directory : `${ directory }/`);

/** `path`, resolved, as macOS spells /private/var, /private/tmp and /private/etc through their links, without /private */
const canonical = (path: string) => posix.resolve(path).replace(/^\/private(?=\/(?:var|tmp|etc)(?:\/|$))/, '');

/** The absolute paths a command's words name, wherever a path starts in them, as in a script it's given, or an option's value */
const pathsNamedBy = (words: readonly string[]) => words.flatMap(word => pathsIn(word));

/**
 * Whether a command other than the tests' names what one of `paths` is: the path itself, wherever it starts a word, as
 * in `cat > /tmp/mock.js`, `node -e "…writeFileSync('/tmp/mock.js')"` or `--out=/tmp/x.json`, or, for a command that
 * makes what it names, such as mkdir or cp, a directory the path is in. A command that only says where, or with what,
 * the others work, such as cd or export, names none
 */
const namesExactly = (command: Command, paths: readonly string[]) => {
    if (SETTINGS.has(command.name)) {
        return false;
    }
    const named = pathsNamedBy([ ...command.args, ...command.targets ]);
    return paths.some(path => named.some(word => path === word || (WRITERS.has(command.name) && isIn(path, word))));
};

/**
 * Whether a command of the tests' mentions one of `paths`: anywhere in its words, its variable assignments included,
 * as an option's value may, or as a directory the path is in, as TMPDIR=/tmp/foo names /tmp/foo/abc
 */
const mentions = (command: Command, paths: readonly string[]) => {
    const words = [ ...command.words, ...command.targets ];
    const named = pathsNamedBy(words);
    return paths.some(path => words.some(word => word.includes(path)) || named.some(word => isIn(path, word)));
};

/**
 * Whether a line says a process couldn't be started for want of permission, as node's spawn and spawnSync say it: a
 * spawn, then EPERM or EACCES after it. Looked for one after the other, so that a long line of many spawns takes no
 * longer than reading it, as one pattern for both, backtracking from each spawn, would
 */
export const isSpawnFailure = (line: string) => {
    const spawn = /\bspawn(?:Sync)?\b/.exec(line);
    return spawn !== null && /\b(?:EPERM|EACCES)\b/.test(line.slice(spawn.index + spawn[0].length));
};

/**
 * The refusals without an absolute path that stop the shell call they're in, whatever else it runs: a shell's that
 * couldn't write a here-document's or a process substitution's file, and a process that couldn't be started. Any
 * other without one, such as of a relative path, which is most likely the working copy's, is only named
 */
const STOPS_THE_CALL: ReadonlyArray<(line: string) => boolean> = [
    // as zsh says it, and bash: can't, or cannot, here document, or here-document
    line => /(?:can't|cannot) create temp file for here[- ]document/i.test(line),
    line => /process substitution failed/i.test(line),
    line => isSpawnFailure(line),
];

/** How long a line of an agent's output can be, in what the harness says of it */
const SAID_LINE_LENGTH = 200;

/** A line as the harness can say it: cut short, between characters, past SAID_LINE_LENGTH */
const cut = (line: string) => [ ...line ].length > SAID_LINE_LENGTH ? `${ [ ...line ].slice(0, SAID_LINE_LENGTH - 1).join('') }…` : line;

/** A line of a shell command's output that says the agent's sandbox refused it something, with the command */
export class SandboxDenial {

    /**
     * The refusal `line` said, in the shell call `command`. It kept the project's tests or type check from running
     * when the call runs them, unless another of its commands names what was refused and they don't, such as the
     * file a redirection wrote to /tmp before the tests ran. A call whose command isn't known is taken to run them
     */
    static of(command: string, line: string): SandboxDenial {
        const commands = commandsOf(command);
        const checks = commands.filter(runsChecks);
        const paths = pathsIn(line);
        // the directory the call last moves to before its last check, each move from where the one before it led, where
        // the checks run, and so write
        const lastCheck = commands.findLastIndex(runsChecks);
        const ranIn = commands.slice(0, Math.max(lastCheck, 0)).filter(other => MOVES.has(other.name))
            .reduce<string | undefined>((at, move) => {
                const [ to ] = move.args.filter(arg => arg === '-' || ! arg.startsWith('-'));
                // a move back, home, or to where a variable says, such as cd -, cd, cd ~ or popd, leads where it can't be told
                if (move.name === 'popd' || to === undefined || to === '-' || /^[~$]/.test(to)) {
                    return undefined;
                }
                return to.startsWith('/') ? posix.resolve(to) : at === undefined ? undefined : posix.resolve(at, to);
            }, undefined);
        const theirs = checks.some(check => mentions(check, paths)) || (ranIn !== undefined && paths.some(path => isIn(path, ranIn)));
        const elsewhere = paths.length > 0 && commands.some(other => ! checks.includes(other) && namesExactly(other, paths)) && ! theirs;
        // a refusal that says no path was refused is the tests' only when it stops the call, as one of a here-document does
        const stops = refusedPathsIn(line).length > 0 || STOPS_THE_CALL.some(stopping => stopping(line));
        return new SandboxDenial(command, cut(redact(line)), commands.length === 0 || (checks.length > 0 && stops && ! elsewhere), refusedPathsIn(line));
    }

    /** The shell command, as the agent ran it */
    readonly command: string;
    /** What its output said, as the harness can say it, cut short past SAID_LINE_LENGTH, though it's told by the whole line */
    readonly line: string;
    private readonly checks: boolean;
    /** The paths the whole line says were refused */
    readonly refused: readonly string[];

    private constructor(command: string, line: string, checks: boolean, refused: readonly string[]) {
        this.command = command;
        this.line = line;
        this.checks = checks;
        this.refused = refused;
    }

    /**
     * Whether it kept the project's tests or type check from running: it was refused in a shell call that runs them,
     * with a package manager's test script, or another that tests or type checks, tsc or mocha, as themselves, or run
     * by npx, cross-env, node, a shell's -c or a package manager, and not in another command of the call, which names
     * the path that was refused, or a directory it's in, where none of the tests' commands mentions it, nor is it in
     * the directory the call last moved to before them
     */
    keepsChecksFromRunning(): boolean {
        return this.checks;
    }

    toString(): string {
        return this.line;
    }

    toJSON(): { command: string, line: string, keepsChecksFromRunning: boolean } {
        // the command is kept as the agent ran it, which the checks of other commands read, but saved without what looks like a token
        return { command: redact(this.command), line: this.line, keepsChecksFromRunning: this.checks };
    }
}

/** Every host an agent's sandbox blocked, by the lines its tests printed, as Kiro's network policy says it */
const blockedHostsIn = (lines: readonly string[]) => lines.flatMap(line => [ ...line.matchAll(/Blocked by Kiro sandbox network policy: ([\w.-]+)/g) ].map(([ , host ]) => host));

/** Whether a host is one of the local API server's, which the sandbox is to let the tests reach, or a loopback address */
export const isLocalHost = (host: string) => [ ...ALLOWED_HOSTS, '::1' ].includes(host.toLowerCase());

/**
 * The hosts an agent's sandbox blocked, by the lines its tests printed, once each, in order, as Kiro's network policy
 * says it: `Blocked by Kiro sandbox network policy: api.mathjs.org`, which mocha's test prints when its request is
 * answered with it. Such a run sent its tests to another host than the local API server, as the sandbox kept it from
 * doing, which isn't an environment problem. The local API server's hosts are left out, in any case: the sandbox is to
 * let the tests reach it, so a block of it is the environment's doing, as localServerUnreachableIn says
 */
export function hostsBlockedIn(lines: readonly string[]): string[] {
    return [ ...new Set(blockedHostsIn(lines).filter(host => ! isLocalHost(host))) ];
}

/** The local API server's hosts, as node names them in a connection's error */
const LOCAL_HOSTS = '(?:127\\.0\\.0\\.1|localhost|\\[::1\\]|::1|::ffff:127\\.0\\.0\\.1)';

/** The errors with which node says a connection couldn't be made, or a sandbox refused it */
const CONNECTION_FAILURES = '(?:ECONNREFUSED|EPERM|EACCES|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH)';

/**
 * How node says a connection to the local API server, listening on `port`, failed: `connect EPERM 127.0.0.1:4170`, as
 * http and undici say it, and `request to http://127.0.0.1:4170/v4/ failed, reason: connect ECONNREFUSED`, as
 * node-fetch says it, but not a line that only names an error and the server, such as a test's title
 */
const connectionFailures = (port: number) => [
    new RegExp(`\\bconnect ${ CONNECTION_FAILURES } ${ LOCAL_HOSTS }:${ port }\\b`),
    new RegExp(`\\brequest to https?://${ LOCAL_HOSTS }:${ port }\\b\\S* failed, reason: connect ${ CONNECTION_FAILURES }\\b`),
];

/**
 * The first of the lines the tests printed that says they couldn't reach the local API server, listening on `port`, or
 * undefined: a block of it by the agent's sandbox, as Kiro's network policy says it, or a connection to it that failed,
 * as node says it, such as `Error: connect EPERM 127.0.0.1:4170`, whatever the sandbox's wording. Either is the
 * environment's doing, though the tests ran, and printed their results
 */
export function localServerUnreachableIn(lines: readonly string[], port: number): string | undefined {
    const failures = connectionFailures(port);
    return lines.find(line => blockedHostsIn([ line ]).some(isLocalHost) || failures.some(failure => failure.test(line)));
}

/**
 * How Copilot's shell tool ends the output of a call whose network access its sandbox blocked, which names no host:
 * `<sandbox is active and blocked this command's network access. …>`
 */
export const COPILOT_NETWORK_BLOCK = /^<sandbox is active and blocked this command's network access\b/;

/** What the harness calls a host a network block named no way it could tell */
export const UNNAMED_HOST = 'an unnamed host';

/** The hosts of the URLs `texts` name, as URLs read them, lower case, without an IPv6 address's brackets, once each, in order */
const hostsOfUrlsIn = (texts: readonly string[]) => [ ...new Set(texts.flatMap(text => [ ...text.matchAll(/\bhttps?:\/\/[^\s'"`<>]+/gi) ]
    .flatMap(([ url ]) => URL.canParse(url) ? [ new URL(url).hostname.replace(/^\[(.*)\]$/, '$1') ] : [])
    // a host a real URL can have, not a shell variable's, such as $HOST or ${API_HOST}, which URL lets through
    .filter(host => /^[\w.-]+$|^[0-9a-f:.]+$/i.test(host)))) ];

/** The lines of a call's output that say a request failed, whose URLs name where it was sent, unlike a notice's link */
const REQUEST_FAILURES = /\b(?:request to|fetch failed|connect E[A-Z]+|getaddrinfo|ENOTFOUND|EAI_AGAIN|ECONN[A-Z]+|ETIMEDOUT)\b/;

/** Whether a line says a request failed, as told by its words, rather than by a URL's, as one whose path says connect */
const saysARequestFailed = (line: string) => REQUEST_FAILURES.test(withoutUrls(line));

/** The package managers whose test script the project's replacements point at the local API server */
const PACKAGE_MANAGERS = new Set([ 'npm', 'pnpm', 'yarn', 'bun' ]);

/** Whether a command runs the project's test script, `test`, which the replacements point at the local API server, rather than mocha some other way */
const runsTheTestScript = (command: Command) => {
    if (! PACKAGE_MANAGERS.has(command.name)) {
        return false;
    }
    const found = operands(command.name, command.args);
    // yarn workspace <name> <command> runs the command in a workspace, as runs reads it
    const [ first, second ] = command.name === 'yarn' && found[0]?.word === 'workspace' ? found.slice(2) : found;
    // bun test is bun's own test runner, not the project's script, which only bun run test runs
    return (command.name !== 'bun' && [ 'test', 't', 'tst' ].includes(first?.word ?? ''))
        || ([ 'run', 'run-script' ].includes(first?.word ?? '') && second?.word === 'test');
};

/** The commands that reach no network, so that a block of the call can't be theirs: the shell's own, and ones that only read or print */
const OFFLINE_COMMANDS = new Set([
    'cd', 'export', 'unset', 'set', 'echo', 'printf', 'true', 'false', 'test', '[', 'pwd', 'sleep', 'ls', 'cat', 'head', 'tail', 'tee', 'grep', 'wc', 'sort',
    'mktemp', 'mkdir', 'rm', 'cp', 'mv', 'touch', 'basename', 'dirname', 'date',
]);

/**
 * Whether a command of a call that also runs the tests could have had its network access blocked instead: not the tests
 * themselves, nor the type check, a shell that only runs a script, whose commands are the call's own, nor a command
 * that reaches no network
 */
const couldHaveBeenBlocked = (command: Command) => ! runs(command, TESTS) && ! runsChecks(command) && scriptOf(command) === undefined && ! OFFLINE_COMMANDS.has(command.name);

/** The hosts `texts` name, but the local API server's when they name another, which the sandbox lets the tests reach */
const blockableHostsIn = (texts: readonly string[]) => {
    const hosts = hostsOfUrlsIn(texts);
    return hosts.some(host => ! isLocalHost(host)) ? hosts.filter(host => ! isLocalHost(host)) : hosts;
};

/**
 * The hosts the agent's sandbox blocked a shell call from reaching, each with the line of its output that says so: as
 * Kiro's network policy names them, and, for a call Copilot's sandbox blocked, whose note names none, the hosts of the
 * URLs the call's command names, or else its output, or else `fallbacks`, the texts of the project's replacements,
 * whose URLs the project's tests reach when the local API server's isn't given them, or else UNNAMED_HOST, which is
 * also what a call is blocked from when a command other than its tests, such as npm install, could have been the one
 */
export function hostsBlockedBy(call: { command: string, output: readonly string[] }, fallbacks: readonly string[]): Array<{ host: string, line: string }> {
    const named = call.output.flatMap(line => blockedHostsIn([ line ]).map(host => ({ host, line })));
    const note = call.output.find(line => COPILOT_NETWORK_BLOCK.test(line));
    if (note === undefined) {
        return named;
    }
    // the tests' commands' words, so that a comment, or another command, names nothing, and the output's failed
    // requests, so that a notice's link names nothing either, together, so that npm's echo of the local API server's
    // URL doesn't hide another host. Where neither names one, the project's test script sent the tests to the local API
    // server, as the project's replacements point it there, and anything else, such as mocha run without it, to the
    // project's fallback
    const commands = commandsOf(call.command);
    const tests = commands.filter(command => runs(command, TESTS));
    // and what the call exports before its last test, which the tests get too
    const exported = commands.slice(0, commands.findLastIndex(command => runs(command, TESTS))).filter(command => command.name === 'export');
    const failed = call.output.filter(saysARequestFailed);
    // Copilot's note doesn't say which command of the call it blocked, so when a command other than the tests could have
    // been the one, such as npm install before npm test, the host the tests would have reached is only a guess
    const ambiguous = commands.some(couldHaveBeenBlocked);
    // and when one could, the tests' own words don't say what was blocked: only a request the output says failed does
    const requested = blockableHostsIn(ambiguous ? failed : [ ...[ ...exported, ...tests ].flatMap(command => command.words), ...failed ]);
    const script = tests.some(runsTheTestScript);
    const fallback = blockableHostsIn(fallbacks);
    const hosts = requested.length > 0 ? requested : ambiguous ? [ UNNAMED_HOST ] : script ? [ ALLOWED_HOSTS[0] ] : fallback.length > 0 ? fallback : [ UNNAMED_HOST ];
    return [ ...named, ...hosts.map(host => ({ host, line: note })) ];
}

/** A variable a shell call's own assignment, before a command, pointed at a directory, as `JOBS_DIR=/tmp/x-jobs npm test` does */
export interface Override {
    readonly variable: string;
    readonly path: string;
}

/** The assignments at the start of `words`, such as `JOBS_DIR=/tmp/x-jobs` in `JOBS_DIR=/tmp/x-jobs npm test` */
const leadingAssignments = (words: readonly string[]): Override[] => {
    const assignments: Override[] = [];
    for (const word of words) {
        // env's own assignments are the command's, as `env JOBS_DIR=/tmp/x-jobs npm test` gives them
        if (word === 'env') {
            continue;
        }
        const assignment = /^(\w+)=(.*)$/s.exec(word);
        if (assignment === null) {
            break;
        }
        assignments.push({ variable: assignment[1], path: assignment[2] });
    }
    return assignments;
};

/**
 * The assignments a command gives the process it starts: before its name, and after env's or cross-env's, as
 * `npx cross-env JOBS_DIR=/tmp/x-jobs mocha` gives them. An export's are the shell's, not one command's, so they're left out
 */
const assignmentsOf = (command: Command): Override[] => {
    const runner = command.name === 'npx' && command.args[0] === 'cross-env' ? command.args.slice(1)
        : command.name === 'cross-env' ? command.args : [];
    return [ ...leadingAssignments(command.words), ...leadingAssignments(runner) ];
};

/**
 * The project's directories, by variable, `directories`, that the tests' commands of the call `denial` was refused in
 * pointed elsewhere, with their own assignments, at every path the refusal names, or a directory it's in, which is the
 * agent's choice, not its environment's doing. None when any path it names isn't one of theirs, or when an assignment
 * points a variable at the project's own directory, or a directory it's in, or at the root, whose refusal is the
 * environment's
 */
export function overridesBehind(denial: SandboxDenial, directories: Readonly<Record<string, string>>): Override[] {
    const refused = denial.refused.map(canonical);
    const assignments = commandsOf(denial.command).filter(command => runs(command, TESTS)).flatMap(assignmentsOf)
        .filter(({ variable, path }) => {
            const own = directories[variable];
            return own !== undefined && posix.isAbsolute(path) && canonical(path) !== '/' && ! isIn(canonical(own), canonical(path));
        });
    const behind = refused.map(path => assignments.find(assignment => isIn(path, canonical(assignment.path))));
    if (refused.length === 0 || behind.some(assignment => assignment === undefined)) {
        return [];
    }
    return [ ...new Map(behind.map(assignment => [ `${ assignment!.variable }=${ assignment!.path }`, assignment! ])).values() ];
}

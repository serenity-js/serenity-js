// The tools the agents' shell commands run from outside the run's directory, such as node for npm test and tsc. Kiro's
// sandbox closes the filesystem, but for the run's directory, the system's tool folders and what its rules allow, so
// the run's Kiro settings allow reads of these. Node.js gives up looking a command up on PATH with EPERM at an entry
// the sandbox refuses, such as sdkman's ~/.sdkman/candidates/java/current/bin, whose current is a link, so the agents'
// PATH has only the system's directories and the tools', as they resolve.
import { accessSync, constants, realpathSync, statSync } from 'node:fs';
import { userInfo } from 'node:os';
import { basename, delimiter, dirname, isAbsolute, join, resolve, sep } from 'node:path';

/** The commands the projects' scripts and checks run, whose installations the agents' shell commands need */
export const TOOL_COMMANDS = [ 'node', 'npm', 'npx' ] as const;

/**
 * The system's directories of commands, as macOS's /etc/paths and Linux's default PATH name them, which the agents'
 * sandboxes let shell commands read, as Kiro's "block" mode opens the system's tool folders
 */
const SYSTEM_DIRECTORIES = [ '/usr/local/bin', '/usr/local/sbin', '/System/Cryptexes/App/usr/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin' ];

/** Whether `path` is `directory` or inside it, both absolute, as they resolve, so that `//` or a trailing `/` doesn't count */
const isWithin = (path: string, directory: string) => {
    const [ inner, outer ] = [ resolve(path), resolve(directory) ];
    return inner === outer || inner.startsWith(outer.endsWith(sep) ? outer : `${ outer }${ sep }`);
};

/**
 * The directories of the tools the agents' shell commands run, and the user's home directory, as each of the ways to
 * it spells it, which the tools are found in or not
 */
export class ToolDirectories {

    /**
     * `directories`, in order, without repeats or those inside another, with `homes`, the spellings of the user's home
     * directory: as HOME has it, as the account has it, and each as it resolves through links. It leaves out `/`, and
     * the home directory and any directory it's in, since a rule that let shell commands read one would open the whole
     * home directory, such as when n installs node in ~/bin, whose installation would be the home directory.
     */
    static of(directories: readonly string[], homes: string | readonly string[], resolved: Readonly<Record<string, string>> = {}): ToolDirectories {
        const spellings = (typeof homes === 'string' ? [ homes ] : homes).filter(home => home !== '');
        const unique = (paths: string[]) => paths.filter((path, index) => paths.indexOf(path) === index);
        const safe = unique(directories.map(directory => resolve(directory))
            .filter(directory => directory !== sep && ! spellings.some(home => isWithin(home, directory))));
        return new ToolDirectories(safe.filter(directory => ! safe.some(other => other !== directory && isWithin(directory, other))), unique(spellings), resolved);
    }

    readonly directories: readonly string[];
    /** The spellings of the user's home directory, which the agents' sandboxes close, but for the tools' directories in it */
    readonly homes: readonly string[];
    /**
     * Where each of the tools' directories on PATH that reaches them through a link resolves, such as fnm's
     * ~/.local/state/fnm_multishells/<shell>/bin, whose <shell> is a link: a sandbox that closes the home directory
     * closes the link too, so the agents' PATH has the directory it resolves to instead
     */
    readonly resolved: Readonly<Record<string, string>>;

    private constructor(directories: readonly string[], homes: readonly string[], resolved: Readonly<Record<string, string>>) {
        this.directories = directories;
        this.homes = homes;
        this.resolved = resolved;
    }

    /**
     * `path`, a PATH, with only the directories the agents' sandboxes let shell commands read: the system's, and the
     * tools', as they resolve, where they're reached through a link. node gives up looking a command up at a directory
     * a sandbox closes, with EPERM, and zsh says a command it can't find there is "operation not permitted", rather
     * than "command not found", as with /pkg/env/global/bin, which macOS's /etc/paths.d puts on PATH
     */
    pathFrom(path: string): string {
        return path.split(delimiter)
            .filter(entry => isAbsolute(entry))
            .map(entry => this.resolved[resolve(entry)] ?? entry)
            .filter(entry => SYSTEM_DIRECTORIES.includes(resolve(entry)) || this.directories.some(directory => isWithin(entry, directory)))
            .join(delimiter);
    }

    toString(): string {
        return this.directories.join(', ');
    }

    toJSON(): { directories: readonly string[], homes: readonly string[], resolved: Readonly<Record<string, string>> } {
        return { directories: this.directories, homes: this.homes, resolved: this.resolved };
    }
}

/** What ToolFinder looks a command up with */
export interface ToolLookup {
    realpath(path: string): string;
    isExecutable(path: string): boolean;
    /** The home directory of the account the harness runs as, whatever HOME says */
    userHome(): string;
}

export function nodeToolLookup(): ToolLookup {
    return {
        realpath: path => realpathSync(path),
        userHome: () => userInfo().homedir,
        isExecutable: path => {
            try {
                accessSync(path, constants.X_OK);
                return statSync(path).isFile();
            }
            catch {
                return false;
            }
        },
    };
}

/** Finds the tools' directories, as the host's PATH has them */
export class ToolFinder {

    private readonly lookup: ToolLookup;

    constructor(lookup: ToolLookup) {
        this.lookup = lookup;
    }

    /**
     * The directories of `commands`, as the first of `host.PATH`'s directories that has each finds it: that directory,
     * and the installation the command resolves to, such as ~/.nvm/versions/node/v24.11.0 for its bin/node. A
     * version manager, such as fnm, may link the command into a directory of its own, outside its installation.
     */
    find(host: NodeJS.ProcessEnv, commands: readonly string[] = TOOL_COMMANDS): ToolDirectories {
        const spelled = [ host.HOME ?? '', this.userHome() ].filter(home => home !== '');
        const homes = [ ...spelled, ...spelled.flatMap(home => this.resolved(home)) ];
        const directories = commands.flatMap(command => {
            const found = this.locate(command, host);
            return found === undefined ? [] : [ dirname(found), ...installationOf(command, this.lookup.realpath(found)) ];
        });
        // a directory that links to the home directory, or to one it's in, would open it as much as its own spelling
        const opensHome = (directory: string) => this.resolved(directory)
            .some(real => real === sep || homes.some(home => isWithin(home, real)));
        const safe = directories.filter(directory => ! opensHome(directory));
        const linked = safe.flatMap(directory => this.resolved(directory).filter(real => real !== resolve(directory)).map(real => [ resolve(directory), real ]));
        // where a link resolves to is a tool directory too, so that the agents' PATH keeps it, and Kiro and Copilot read it
        return ToolDirectories.of([ ...safe, ...linked.map(([ , real ]) => real) ], homes, Object.fromEntries(linked));
    }

    /** The account's home directory, or '' where the account has no entry, as in a container run as another user */
    private userHome(): string {
        try {
            return this.lookup.userHome();
        }
        catch {
            return '';
        }
    }

    /** `path` as it resolves through links, or nothing when it isn't there */
    private resolved(path: string): string[] {
        try {
            return [ this.lookup.realpath(path) ];
        }
        catch {
            return [];
        }
    }

    /**
     * Where `command` is, in the first of `host.PATH`'s absolute directories that has it, as a shell would find it,
     * links unresolved, or `undefined`. The agents are started from where this finds them, since their PATH has only the
     * system's directories and the tools', and the agents' CLIs may be installed elsewhere, such as in ~/.local/bin.
     */
    locate(command: string, host: NodeJS.ProcessEnv): string | undefined {
        return (host.PATH ?? '').split(delimiter)
            .filter(entry => isAbsolute(entry))
            .map(entry => join(entry, command))
            .find(candidate => this.lookup.isExecutable(candidate));
    }
}

/**
 * What shell commands need of the installation of `command`, from where it resolves, `real`. For an installation's own
 * executable, `<x>/bin/<command>`, that's its bin and lib/node_modules, such as ~/.nvm/versions/node/v24.11.0/bin and
 * lib/node_modules, rather than all of `<x>`, which may be a directory many tools share, such as ~/.local. For npm's
 * own `<x>/npm/bin/<command>-cli.js`, it's npm's directory. For anything else, such as a version manager's shim linked
 * to its own executable, it's only the directory that executable is in.
 */
function installationOf(command: string, real: string): string[] {
    const bin = dirname(real);
    if (basename(bin) !== 'bin') {
        return [ bin ];
    }
    if (basename(real) === command) {
        return [ bin, join(dirname(bin), 'lib', 'node_modules') ];
    }
    return basename(dirname(bin)) === 'npm' && basename(real) === `${ command }-cli.js` ? [ dirname(bin) ] : [ bin ];
}

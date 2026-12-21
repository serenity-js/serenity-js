// The agents the evaluation runs, in the order compare.md shows their runs. A third agent is a module of its own, like
// kiro.ts, and two lines here: its id in AGENTS, and its adapter in ADAPTERS.
import { mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import type { ToolDirectories } from '../agent-tools.ts';
import { run, type RunOptions } from '../child-processes.ts';
import type { AgentAdapter } from './agent.ts';
import { copilot } from './copilot.ts';
import { kiro } from './kiro.ts';

export type { AgentAdapter } from './agent.ts';

export const AGENTS = [ 'kiro', 'copilot' ] as const;
export type Agent = typeof AGENTS[number];

export const ADAPTERS: { readonly [A in Agent]: AgentAdapter<A> } = { kiro, copilot };

export function adapterOf<A extends Agent>(agent: A): AgentAdapter<A> {
    return ADAPTERS[agent];
}

/** What versionOf says of an agent whose CLI can't start */
export const NOT_INSTALLED = 'not installed';

/** What the agent's --version prints, trimmed, or `not installed` when it can't start or fails. */
export function versionOf(adapter: Pick<AgentAdapter, 'executable'>, runCommand: (command: string, args: string[], options?: RunOptions) => string = run): string {
    try {
        return runCommand(adapter.executable, [ '--version' ], { stdio: [ 'ignore', 'pipe', 'ignore' ] }).trim();
    }
    catch {
        return NOT_INSTALLED;
    }
}

/**
 * A run's homes: its HOME, instead of the user's, its TMPDIR, instead of the system's, and zsh's TMPPREFIX in it, npm's cache, which every run shares, and each agent's home, keyed by
 * its home variable, such as KIRO_HOME, with the agent's constant variables, such as COPILOT_AUTO_UPDATE.
 */
export type AgentHomes = { HOME: string, TMPDIR: string, TMPPREFIX: string, npm_config_cache: string } & Record<string, string>;

/**
 * Empty homes for a run, in `directory`, and npm's cache in `npmCache`, which is kept, since every run shares it. Every
 * run gets every agent's home, in `<directory>/<agent>`, whichever agent it runs, with that agent's settings in it.
 * Each run's Kiro unpacks its runtime into its HOME's Library/Application Support/kiro-cli, and Copilot its package
 * into Library/Caches/copilot. Its TMPDIR is `temporary`, emptied too, which is to be short, since a socket's path
 * can't be longer than 104 bytes on macOS. Both agents' settings let its shell commands read `tools`, which their
 * sandboxes would close, and write in its HOME, its TMPDIR and npm's cache, as they're spelled and as they resolve.
 * Next to its HOME, in `commandsIn(HOME)`, first on its agent's PATH, is a mktemp that makes its files in its TMPDIR,
 * which both agents' settings let its shell commands read, but not write, so that nothing they do can replace a command
 * the agent's CLI runs by its name.
 */
export function prepareAgentHomes(directory: string, npmCache: string, tools: ToolDirectories, temporary: string): AgentHomes {
    rmSync(directory, { recursive: true, force: true });
    rmSync(temporary, { recursive: true, force: true });
    const homes = agentHomesIn(directory, npmCache, temporary);
    mkdirSync(homes.HOME, { recursive: true });
    mkdirSync(homes.TMPDIR, { recursive: true });
    mkdirSync(homes.npm_config_cache, { recursive: true });
    const commands = commandsIn(homes.HOME);
    mkdirSync(commands, { recursive: true });
    writeFileSync(join(commands, 'mktemp'), MKTEMP, { mode: 0o755 });
    // where the run's shell commands write, but its working copy: its own HOME and TMPDIR, so that /tmp stays closed,
    // and npm's cache. The sandboxes may match a path as it resolves, such as /var/folders as /private/var/folders
    const given = [ homes.HOME, homes.TMPDIR, homes.npm_config_cache ];
    const writable = [ ...new Set([ ...given, ...given.map(path => realpathSync(path)) ]) ];
    const readable = [ ...tools.directories, ...new Set([ commands, realpathSync(commands) ]) ];
    for (const agent of AGENTS) {
        const adapter = adapterOf(agent);
        mkdirSync(homes[adapter.homeVariable], { recursive: true });
        adapter.prepareHome(homes[adapter.homeVariable], readable, writable);
    }
    return homes;
}

/** The directory of a run's own commands, such as its mktemp, next to its HOME, `home`, first on its agent's PATH */
export const commandsIn = (home: string) => join(dirname(home), 'bin');

/**
 * A mktemp that makes its files in TMPDIR, as GNU's does, where macOS's makes them in the user's temporary directory,
 * as confstr's _CS_DARWIN_USER_TEMP_DIR names it, whatever TMPDIR says, which the agents' sandboxes refuse, since it
 * holds the default --work and every run's TMPDIR. It passes the system's mktemp -p "$TMPDIR" when it's given no
 * template and no -p of its own, and its arguments as they are otherwise, or when they're options it doesn't know, so a
 * relative template is still made in the working directory. It reads --directory, --quiet and --dry-run as -d, -q and
 * -u. Given -t with a template too, the -t file is made where the system's mktemp makes it, since -p would move the
 * template.
 */
const MKTEMP = `#!/bin/sh
# made by the skill evaluator: makes mktemp's files in TMPDIR, as GNU's mktemp does, rather than in the user's
# temporary directory, which macOS's mktemp uses whatever TMPDIR says
if [ -n "$TMPDIR" ]; then
    ended=
    for argument do
        shift
        if [ -n "$ended" ]; then
            set -- "$@" "$argument"
            continue
        fi
        case $argument in
            --) ended=1; set -- "$@" -- ;;
            --directory) set -- "$@" -d ;;
            --quiet) set -- "$@" -q ;;
            --dry-run) set -- "$@" -u ;;
            *) set -- "$@" "$argument" ;;
        esac
    done
    while getopts ':dp:qt:u' option; do
        case $option in
            p|:|\\?) exec /usr/bin/mktemp "$@" ;;
        esac
    done
    if [ "$OPTIND" -gt "$#" ]; then
        exec /usr/bin/mktemp -p "$TMPDIR" "$@"
    fi
fi
exec /usr/bin/mktemp "$@"
`;

/** Where prepareAgentHomes puts a run's homes, in `directory`, with each agent's constant variables, without making any of them */
function agentHomesIn(directory: string, npmCache: string, temporary: string): AgentHomes {
    // zsh names the files of its here-documents and =(…) process substitutions with the prefix TMPPREFIX, /tmp/zsh
    // unless it's set, rather than in TMPDIR, so without it they fail in a sandbox that keeps /tmp closed. A prefix in
    // the run's TMPDIR, which is there, names files in it, as <TMPDIR>/zshXXXXXX
    const homes: AgentHomes = { HOME: join(directory, 'home'), TMPDIR: temporary, TMPPREFIX: join(temporary, 'zsh'), npm_config_cache: npmCache };
    for (const agent of AGENTS) {
        const adapter = adapterOf(agent);
        Object.assign(homes, { [adapter.homeVariable]: join(directory, adapter.id) }, adapter.environment);
    }
    return homes;
}

/** The variables prepareAgentHomes sets, but HOME and TMPDIR, which are among the basics every environment has, so a project's directory can't be named one. */
export function homeVariables(): string[] {
    return [ ...AGENTS.flatMap(agent => [ adapterOf(agent).homeVariable, ...Object.keys(adapterOf(agent).environment) ]), 'npm_config_cache', 'TMPPREFIX' ];
}

/** What's missing for the given agents to authenticate with empty homes, in the order of AGENTS. */
export function credentialProblems(agents: readonly Agent[], env: NodeJS.ProcessEnv): string[] {
    return AGENTS.filter(agent => agents.includes(agent)).flatMap(agent => adapterOf(agent).credentialProblem(env) ?? []);
}

/** Anything else of the user's that would reach the given agents' runs, such as Copilot's personal skills. */
export function otherProblems(agents: readonly Agent[], userHome: string): string[] {
    return AGENTS.filter(agent => agents.includes(agent)).flatMap(agent => adapterOf(agent).otherProblems(userHome));
}

// What a run's processes get to see: the agent, and the harness's checks of what it did, such as tsc and npm test.
// Each gets the basics of an environment, without credentials but the agent's own, and the directories the run's
// project names, in the run's directory, the same for both, so the code the agent tried is the code that's scored.
import { delimiter, join } from 'node:path';

import type { ToolDirectories } from './agent-tools.ts';
import { adapterOf, type Agent, type AgentHomes, AGENTS, commandsIn, homeVariables } from './agents/index.ts';
import { SANDBOX_VARIABLES, type SandboxPaths, sandboxPathsOf } from './sandbox.ts';

// what a command line needs to work, and nothing that would identify or authorise anything
const ENVIRONMENT_BASICS = [ 'PATH', 'HOME', 'USER', 'LANG', 'TERM', 'TMPDIR', 'SHELL' ];

/** The local API server is reached directly, never through a proxy the environment, or a sandbox, may name. */
const NO_PROXY = { NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost' };

/** What a command line needs of the host's environment to work, and nothing that would identify or authorise anything */
export function basicsOf(host: NodeJS.ProcessEnv): Record<string, string> {
    return Object.fromEntries(Object.entries(host)
        .filter((entry): entry is [ string, string ] => entry[1] !== undefined && (ENVIRONMENT_BASICS.includes(entry[0]) || entry[0].startsWith('LC_'))));
}

// where corepack keeps the pnpm it downloaded, which starting pnpm needs
const TOOL_SETTINGS = [ 'COREPACK_HOME' ];

/**
 * What the commands that prepare a project need of the host's tools, which a run, its checks and its agent don't: where
 * corepack keeps the pnpm it downloaded.
 */
export function toolsOf(host: NodeJS.ProcessEnv): Record<string, string> {
    return Object.fromEntries(Object.entries(host)
        .filter((entry): entry is [ string, string ] => entry[1] !== undefined && TOOL_SETTINGS.includes(entry[0])));
}

// how the host reaches the network: its proxies, whether Node's own requests use them, and the certificate authorities it
// trusts, such as a company's
const NETWORK_SETTINGS = [ 'HTTP_PROXY', 'HTTPS_PROXY', 'http_proxy', 'https_proxy', 'NO_PROXY', 'no_proxy', 'NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE', 'SSL_CERT_DIR', 'NODE_USE_ENV_PROXY' ];

/**
 * How the host reaches the network, for the commands that prepare a project, which npm installs from the registry: its
 * proxies, and the certificate authorities it trusts. A proxy's URL may hold its own password, but no agent's
 * credential. The runs and the checks reach only the local API server, so they don't get these.
 */
export function networkOf(host: NodeJS.ProcessEnv): Record<string, string> {
    return Object.fromEntries(Object.entries(host)
        .filter((entry): entry is [ string, string ] => entry[1] !== undefined && NETWORK_SETTINGS.includes(entry[0])));
}

/**
 * The variables that change which code a program loads or runs when it starts: Node.js's options and module path, the
 * startup files of bash, sh and zsh, the dynamic linker's, and git's, which can name a program to run.
 */
const LOADER_VARIABLES = /^(NODE_OPTIONS|NODE_PATH|BASH_ENV|ENV|ZDOTDIR|DYLD_.*|LD_.*|GIT_.*)$/;

/**
 * Whether `name` is a variable the harness's checks, their sandbox, or the agents rely on, which a project's directory
 * can't be named, since it would replace it: the basics, the locale, the proxies, npm's configuration, its cache
 * included, which the sandbox reads, the agents' homes and credentials, the network settings, and the variables that change which code a
 * program loads when it starts.
 */
export function isReservedVariable(name: string): boolean {
    return [ ...ENVIRONMENT_BASICS, ...Object.keys(NO_PROXY), ...SANDBOX_VARIABLES, ...homeVariables(), ...AGENTS.flatMap(agent => adapterOf(agent).credentials) ].includes(name)
        || name.startsWith('LC_') || /^npm_config_/i.test(name) || LOADER_VARIABLES.test(name) || NETWORK_SETTINGS.includes(name) || TOOL_SETTINGS.includes(name);
}

/** The environment of a run's processes, in its directory, with the directories its project's project.json names. */
export class RunEnvironment {

    /**
     * The environment of a run in `directory`, whose project names `directories`, by environment variable, as its
     * project.json's `directories` does, each relative to the project. It refuses a variable the harness relies on.
     */
    static of(directory: string, directories: Readonly<Record<string, string>>): RunEnvironment {
        const reserved = Object.keys(directories).find(isReservedVariable);
        if (reserved !== undefined) {
            throw new Error(`a project's directories can't be named ${ reserved }, which the harness, its checks or the agents rely on`);
        }
        return new RunEnvironment(directory, Object.fromEntries(Object.entries(directories).map(([ variable, path ]) => [ variable, join(directory, path) ])));
    }

    readonly directory: string;
    /** The project's directories, by environment variable, each in the run's directory */
    readonly directories: Readonly<Record<string, string>>;

    private constructor(directory: string, directories: Readonly<Record<string, string>>) {
        this.directory = directory;
        this.directories = directories;
    }

    /** What the harness's checks get: the host's basics, without any credentials, and the project's directories */
    forChecks(host: NodeJS.ProcessEnv): Record<string, string> {
        return { ...basicsOf(host), ...NO_PROXY, ...this.directories };
    }

    /**
     * The paths of the checks' sandbox. They come from the host's environment, never from the checks' own, so that
     * nothing the checks' environment holds can move the home the sandbox protects. They're the host's values of the
     * variables the checks get, HOME and TMPDIR, so npm's cache is the one in HOME that the checks' npm uses.
     */
    sandboxPaths(host: NodeJS.ProcessEnv): SandboxPaths {
        return sandboxPathsOf(basicsOf(host), this.directory);
    }

    /**
     * What the agent gets: the host's basics, with the run's HOME instead of the user's, the run's other homes and npm's
     * shared cache, the project's directories, and only that agent's credential: KIRO_API_KEY for Kiro,
     * COPILOT_GITHUB_TOKEN for Copilot. So neither agent sees the other's, or GH_TOKEN, or anything else the user's
     * environment holds, such as cloud credentials. Its PATH is the host's with only the system's directories and
     * `tools`', which the agent's sandbox lets it read, so that node doesn't give up looking a command up, with EPERM,
     * and zsh says a command it can't find is missing. The run's own commands, next to its HOME, such as its mktemp, come first.
     */
    forAgent(agent: Agent, homes: AgentHomes, host: NodeJS.ProcessEnv, tools: ToolDirectories): Record<string, string> {
        const path: Record<string, string> = host.PATH === undefined ? {} : { PATH: [ commandsIn(homes.HOME), tools.pathFrom(host.PATH) ].filter(entry => entry !== '').join(delimiter) };
        return { ...basicsOf(host), ...path, ...homes, ...NO_PROXY, ...this.directories, ...adapterOf(agent).credentialOf(host) };
    }
}

// What the git the harness runs on a specs directory's content is given, so that nothing but its arguments decides
// what it does. git reads the configuration of whoever runs the harness, of the GIT_* variables in its environment,
// and of any repository it finds from its working directory, and a configuration can name a command for git to run: a
// diff driver's textconv, an fsmonitor, a hook. The harness runs git on a specs directory outside the checks' sandbox,
// and its diffs score the rules' examples, so none of those may apply: the diffs are the same whoever runs it.

/** The settings git is given, which leave out the configuration that could change what it does, or run a command */
export const GIT_SETTINGS: readonly string[] = [
    '-c', 'core.quotePath=false',
    '-c', 'core.excludesFile=/dev/null',
    '-c', 'core.attributesFile=/dev/null',
    '-c', 'core.autocrlf=false',
    '-c', 'core.safecrlf=false',
    '-c', 'core.hooksPath=/dev/null',
    '-c', 'core.fsmonitor=false',
    '-c', 'init.templateDir=',
];

/**
 * The environment git gets: `env`, without the GIT_* variables, which would otherwise name a repository, an index, an
 * object directory, a configuration file or more `-c` settings of their own, and with git's own configuration files
 * left out, so only GIT_SETTINGS apply. `/dev/null` is an empty configuration file on every system the harness runs on.
 */
export function gitEnvironment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
    const harness = Object.fromEntries(Object.entries(env).filter(([ name ]) => ! name.startsWith('GIT_')));
    return { ...harness, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' };
}

/** Whether an entry of a directory is one git would take for a repository's, as a .git directory or file, in any case */
export const isGitEntry = (name: string): boolean => name.toLowerCase() === '.git';

/** Why a .git at `path` is refused */
export const gitEntryProblem = (path: string): string =>
    `${ path } is a .git, which a specs directory may not have: git would take it for a repository's, and run what its configuration names`;

/**
 * The commit `revision` stands for, in full, in the repository `directory` is in, at its top or in a directory of it:
 * HEAD, by default, or a commit SHA, abbreviated or not, as a project names its template's. Undefined when the
 * directory is in no repository, or the repository has no such commit. git runs with GIT_SETTINGS and
 * gitEnvironment's `env`, and takes the revision as one, never as an option.
 */
export function commitOf(run: (command: string, args: string[], options: { cwd: string, env: NodeJS.ProcessEnv }) => string, env: NodeJS.ProcessEnv) {
    return (directory: string, revision = 'HEAD'): string | undefined => {
        try {
            return run('git', [ ...GIT_SETTINGS, 'rev-parse', '--verify', '--quiet', '--end-of-options', `${ revision }^{commit}` ], { cwd: directory, env: gitEnvironment(env) }).trim() || undefined;
        }
        catch {
            return undefined;
        }
    };
}

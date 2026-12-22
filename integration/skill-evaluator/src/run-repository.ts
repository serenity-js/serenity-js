// A run's working copy as a git repository of the harness's own, so that what the agent changed is a diff: against
// the commit the run started from, rather than HEAD, so an agent that commits its own work is still scored on it.
//
// The agent writes anything in its working copy, so nothing there decides what the harness's git does. Its repository
// is outside the working copy, so the agent's own .git, and the configuration in it, isn't the harness's. The paths
// the diff leaves out are literal pathspecs, with --force, so a .gitignore, an exclude file or a pattern of the
// agent's hides nothing; the working copy's .gitattributes aren't read; and the diff runs no external diff or
// textconv, and shows every file as text. git gets the host's basics, and none of its credentials.
import { basename, join, posix } from 'node:path';

import { adapterOf, AGENTS } from './agents/index.ts';
import type { run as runCommand } from './child-processes.ts';
import type { Filesystem } from './filesystem.ts';
import { GIT_SETTINGS, gitEnvironment } from './git.ts';
import { addedLinesOf } from './project.ts';
import { Change, type HowTouched, type SourceFile, type TouchedFile } from './rules.ts';
import { basicsOf } from './run-environment.ts';
import { gitEntriesUnder } from './tree.ts';
import { projectPathProblem } from './working-copy-paths.ts';

// the agents' own directories, such as .kiro, whole, and the skill directories they read outside them, such as
// .github/skills, as the adapters declare them
const AGENT_DIRECTORIES = AGENTS.flatMap(agent => adapterOf(agent).skills.agentDirectories);
const SKILL_DIRECTORIES = AGENTS.flatMap(agent => adapterOf(agent).skills.reads)
    .filter(read => ! AGENT_DIRECTORIES.some(directory => read === directory || read.startsWith(`${ directory }/`)));

/** What the harness installed, rather than what the agent changed */
const INSTALLED = [ 'node_modules', 'package-lock.json', 'skills-lock.json' ];

/** A path as the working copy has it: relative to its top, without `./`, `..` along it or a trailing slash */
function normalised(path: string): string {
    const relative = posix.normalize(path).replace(/^\.\//, '').replace(/\/+$/, '');
    if (projectPathProblem(path) !== undefined || relative === '' || relative === '.') {
        throw new Error(`a run's diff can't leave out ${ JSON.stringify(path) }, which isn't a path inside the project`);
    }
    return relative;
}

/**
 * The paths a run's diff leaves out, each relative to the top of the working copy, and taken as a path, not a
 * pattern: what the harness installed, the agents' own directories and the skills linked for them, and what the
 * project's tests and code write, its `ignored` paths and its `directories`. Each once.
 */
export function exclusionsOf({ ignored = [], directories = {} }: { ignored?: readonly string[], directories?: Readonly<Record<string, string>> }): string[] {
    return [ ...new Set([ ...INSTALLED, ...AGENT_DIRECTORIES, ...SKILL_DIRECTORIES, ...ignored, ...Object.values(directories) ].map(normalised)) ];
}

/** Where a run started: its commit, which its diff is against, and the paths its diff leaves out */
export interface RunStart {
    readonly commit: string;
    readonly exclusions: readonly string[];
}

// the harness's commits are its own, whoever runs it, and sign nothing; attributes come from the empty tree, not the
// working copy's .gitattributes; and no replace ref, of the agent's or anyone's, stands in for a commit
const SETTINGS = [
    '--no-replace-objects',
    ...GIT_SETTINGS,
    '-c', 'user.name=skill-evaluator', '-c', 'user.email=skill-evaluator@localhost', '-c', 'commit.gpgsign=false',
    '-c', 'attr.tree=4b825dc642cb6eb9a060e54bf8d69288fbee4904',
];

/** The modes git gives a regular file, as against a link, 120000, or a repository's commit, 160000 */
const REGULAR_FILES = new Set([ '100644', '100755' ]);

/** How git's name-status says a file was touched; any other status, such as a change of type, is a change */
const HOW_TOUCHED = new Map<string, HowTouched>([ [ 'A', 'added' ], [ 'D', 'deleted' ] ]);

export class RunRepository {

    private readonly run: typeof runCommand;
    private readonly filesystem: Pick<Filesystem, 'remove' | 'writeFile'>;
    private readonly host: NodeJS.ProcessEnv;
    private readonly repositories: string;

    /**
     * `run` runs git; `host` is the environment whose basics git gets; `repositories` is where the repositories are,
     * one for each working copy, named after it, outside them
     */
    constructor({ run, filesystem, host, repositories }: { run: typeof runCommand, filesystem: Pick<Filesystem, 'remove' | 'writeFile'>, host: NodeJS.ProcessEnv, repositories: string }) {
        this.run = run;
        this.filesystem = filesystem;
        this.host = host;
        this.repositories = repositories;
    }

    /**
     * Commits `directory` as it is, before the agent's run, but for `exclusions`, in a new repository of the harness's,
     * outside it. And gives the agent a repository in it, as a user's project has, with the same commit, which the
     * agent may use as it likes: the harness doesn't read it.
     */
    start(directory: string, exclusions: readonly string[]): RunStart {
        // a .git in the working copy, before its run, is one an earlier run's agent left in the project the runs copy:
        // git would take it for the agent's repository, or the user's, and the harness's git would write in it
        const [ planted ] = gitEntriesUnder(directory);
        if (planted !== undefined) {
            throw new Error(`${ join(directory, planted) } is a .git, which the working copy has before its run: an earlier run's agent may have left it in the project the runs copy`);
        }
        const gitDirectory = this.gitDirectoryOf(directory);
        this.filesystem.remove(gitDirectory);
        this.run('git', [ ...SETTINGS, 'init', '--quiet', '--bare', gitDirectory ], { env: this.environment() });
        this.add(directory, exclusions);
        this.git(directory, 'commit', '--quiet', '--allow-empty', '--message', 'before the run');

        this.run('git', [ ...SETTINGS, 'init', '--quiet' ], { cwd: directory, env: this.environment() });
        this.filesystem.writeFile(join(directory, '.git', 'info', 'exclude'), exclusions.map(path => `/${ path }`).join('\n') + '\n');
        this.run('git', [ ...SETTINGS, 'add', '--all' ], { cwd: directory, env: this.environment() });
        this.run('git', [ ...SETTINGS, 'commit', '--quiet', '--allow-empty', '--message', 'before the run' ], { cwd: directory, env: this.environment() });

        return { commit: this.git(directory, 'rev-parse', 'HEAD').trim(), exclusions };
    }

    /**
     * What changed in `directory` since the run started, committed by the agent or not, but for what the run leaves out.
     * It refuses a run whose agent left a repository of its own in the working copy but at its top, whose files git
     * would only show as a commit.
     */
    diffSince(directory: string, start: RunStart): string {
        const [ nested ] = gitEntriesUnder(directory, start.exclusions).filter(path => path !== '.git');
        if (nested !== undefined) {
            throw new Error(`the agent left a repository in ${ nested }, which would hide the files in it from the diff`);
        }
        this.add(directory, start.exclusions);
        // without renames, as the rules' examples are diffed, so a file the agent moved has every line of it added
        return this.git(directory, 'diff', '--cached', '--no-renames', '--no-ext-diff', '--no-textconv', '--text', start.commit);
    }

    /**
     * What the pattern rules score of a run: the TypeScript files it added lines to, as `diff`, its diffSince, has
     * them, with those lines, and the project's TypeScript files as the run started. Each is read from the harness's
     * repository, as git has it, rather than from the working copy, so a link the agent left there is no file of the
     * run's, and nothing it points to is read. For a case's done patterns, `paths` are the files and directories, of
     * the project, whose files of any kind it also has, as the run left them, with the lines it added to each.
     */
    changeSince(directory: string, start: RunStart, diff: string, paths: readonly string[] = []): Change {
        const added = addedLinesOf(diff);
        // the whole index, rather than a pathspec of each path, which could be more than a command line takes
        const index = this.git(directory, 'ls-files', '--stage', '-z');
        const changed = this.filesIn(directory, index).flatMap(file => {
            const addedLines = added.get(file.path);
            return addedLines === undefined ? [] : [ { ...file, addedLines } ];
        });
        const under = (path: string) => paths.some(each => path === each || path.startsWith(`${ each.replace(/\/$/, '') }/`));
        const after = paths.length === 0 ? [] : this.filesIn(directory, index, under)
            .map(file => ({ ...file, addedLines: added.get(file.path) ?? new Set<number>() }));
        return Change.of(
            changed,
            this.filesIn(directory, this.git(directory, 'ls-tree', '-r', '-z', start.commit)),
            after,
            this.touchedSince(directory, start),
        );
    }

    /**
     * The files of any kind the agent changed, added or deleted since the run started, by path, as `diffSince` has
     * staged them: a file it moved is one it deleted and one it added, and one it only removed lines from, or changed
     * the mode of, is changed. NUL-separated, so a path git would quote is as it is named.
     */
    private touchedSince(directory: string, start: RunStart): TouchedFile[] {
        const fields = this.git(directory, 'diff', '--cached', '--name-status', '-z', '--no-renames', '--no-ext-diff', '--no-textconv', start.commit).split('\0');
        const touched: TouchedFile[] = [];
        for (let index = 0; index + 1 < fields.length; index += 2) {
            touched.push({ path: fields[index + 1], how: HOW_TOUCHED.get(fields[index]) ?? 'changed' });
        }
        return touched.sort((one, other) => one.path < other.path ? -1 : one.path > other.path ? 1 : 0);
    }

    /**
     * The regular files of git's listing, `ls-tree`'s or `ls-files --stage`'s, NUL-terminated, each as
     * `<mode> <type or object> <object or stage>\t<path>`, with their content, by path: the TypeScript ones, or those
     * `wanted` says, of any kind
     */
    private filesIn(directory: string, listing: string, wanted: (path: string) => boolean = path => path.endsWith('.ts')): SourceFile[] {
        return listing.split('\0').filter(Boolean)
            .map(entry => {
                const [ fields, path ] = [ entry.slice(0, entry.indexOf('\t')), entry.slice(entry.indexOf('\t') + 1) ];
                const [ mode, ...rest ] = fields.split(' ');
                return { mode, object: rest.find(field => /^[\da-f]{40,64}$/.test(field)), path };
            })
            .filter((entry): entry is { mode: string, object: string, path: string } => REGULAR_FILES.has(entry.mode) && wanted(entry.path) && entry.object !== undefined)
            .sort((one, other) => one.path < other.path ? -1 : one.path > other.path ? 1 : 0)
            .map(({ object, path }) => ({ path, content: this.git(directory, 'cat-file', 'blob', object) }));
    }

    private add(directory: string, exclusions: readonly string[]): void {
        this.git(directory, 'add', '--all', '--force', '--', '.', ...exclusions.map(path => `:(top,literal,exclude)${ path }`));
    }

    private gitDirectoryOf(directory: string): string {
        return join(this.repositories, `${ basename(directory) }.git`);
    }

    private environment(): NodeJS.ProcessEnv {
        return gitEnvironment(basicsOf(this.host));
    }

    private git(directory: string, ...args: string[]): string {
        return this.run('git', [ ...SETTINGS, '--git-dir', this.gitDirectoryOf(directory), '--work-tree', directory, ...args ], {
            cwd: directory, env: this.environment(), maxBuffer: 64 * 1024 * 1024,
        });
    }
}

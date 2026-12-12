// The paths a specs directory names in a project, such as its directories and its replacements' files, and the files
// its fixture and its cases' references copy into a working copy. The harness writes and deletes them itself, outside
// the checks' sandbox, so each one must lead inside the working copy: as project.json names it, which validate
// checks, and through whatever links the working copy has, which only the working copy can tell.
import { isAbsolute, join, posix, relative, sep } from 'node:path';

import type { Filesystem } from './filesystem.ts';

/** Why a path a project.json names isn't inside the project: it's outside it, or it's the project itself */
export type ProjectPathProblem = 'outside' | 'itself';

/** What's wrong with `path`, as a project.json names it, relative to the project; undefined when it's a path inside it */
export function projectPathProblem(path: string): ProjectPathProblem | undefined {
    if (isAbsolute(path) || posix.isAbsolute(path) || /^[a-z]:/i.test(path) || path.includes('\\')) {
        return 'outside';
    }
    const normalised = posix.normalize(path);
    if (normalised === '.' || normalised === './') {
        return 'itself';
    }
    return normalised === '..' || normalised.startsWith('../') ? 'outside' : undefined;
}

/** A variable's name, as the shell takes it */
const VARIABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function isVariableName(name: string): boolean {
    return VARIABLE_NAME.test(name);
}

/**
 * Whether `name` is safe to use as a single path segment: not empty, not `.` or `..`, and with no path separator or
 * NUL, so joining it onto a directory can't escape it. The harness names scratch directories after a recorded run's
 * id, which is untrusted, so it checks the id before deleting or building anything there.
 */
export function isSafeName(name: string): boolean {
    return name !== '' && name !== '.' && name !== '..' && ! /[/\\\0]/.test(name);
}

/** A path the harness won't write or delete, since it leads outside the working copy it's in */
export class RefusedPath extends Error {}

/**
 * A working copy, with its real path resolved once, when it's made. A path in it is resolved through its links and
 * checked against that real path, so a sandboxed command that replaces the working copy, or a directory in it, with a
 * link between two of the harness's checks can't make a later write or delete escape it.
 */
export class WorkingCopy {

    private readonly filesystem: Pick<Filesystem, 'resolve'>;
    /** Where it is, as its paths are joined onto */
    readonly root: string;
    /** Its real path, resolved when it was made, before any sandboxed command ran */
    readonly real: string;

    constructor(filesystem: Pick<Filesystem, 'resolve'>, root: string, base: string) {
        this.filesystem = filesystem;
        this.root = root;
        this.real = base;
    }

    /**
     * `path` in the working copy, as it's named, with no link resolved. Only safe to write or delete once `inside` has
     * taken the same path: `inside` resolves every link along it, so when it passes, each of this path's parents leads
     * inside the working copy, and removing this path removes an entry in it, a link itself rather than what it points
     * at, since removing a path doesn't follow its last link.
     */
    named(path: string): string {
        return join(this.root, path);
    }

    /**
     * Throws when the working copy no longer leads to its real path, as when a sandboxed command replaced it with a
     * link, so nothing the harness does after the command, such as emptying a directory in it or running a check
     * there, follows that link out of it
     */
    refuseMoved(): void {
        let now: string;
        try {
            now = this.filesystem.resolve(this.root);
        }
        catch (error) {
            throw new RefusedPath(`the working copy, ${ this.root }, isn't where it was when the run started: ${ (error as Error).message }`);
        }
        if (now !== this.real) {
            throw new RefusedPath(`the working copy, ${ this.root }, isn't where it was when the run started: it leads to ${ now } now`);
        }
    }

    /**
     * `path` in the working copy, with every link along it resolved, to write or delete. It throws, with `problem`
     * given why, when the path leads outside the working copy's real path, or to it, or through a link to nothing,
     * which a write would create outside it.
     */
    inside(path: string, problem: (why: string) => string): string {
        let target: string;
        try {
            target = this.filesystem.resolve(`${ this.root }${ sep }${ path }`);
        }
        catch (error) {
            throw new RefusedPath(problem((error as Error).message));
        }
        const within = relative(this.real, target);
        if (within === '') {
            throw new RefusedPath(problem('leads to the working copy itself'));
        }
        if (within === '..' || within.startsWith(`..${ sep }`) || isAbsolute(within)) {
            throw new RefusedPath(problem(`leads outside the working copy, to ${ target }`));
        }
        return target;
    }
}

/** Resolves paths in a working copy through its links, and refuses those that lead outside it. */
export class WorkingCopyPaths {

    private readonly filesystem: Pick<Filesystem, 'resolve'>;

    constructor(filesystem: Pick<Filesystem, 'resolve'>) {
        this.filesystem = filesystem;
    }

    /** The working copy at `root`, with its real path resolved now, before any sandboxed command runs */
    of(root: string): WorkingCopy {
        return new WorkingCopy(this.filesystem, root, this.filesystem.resolve(root));
    }
}

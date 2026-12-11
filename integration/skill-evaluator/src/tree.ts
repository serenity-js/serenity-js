// Walking a directory tree without following symbolic links. The harness copies and reads the specs directory's trees
// outside the checks' sandbox, so a link left in one by mistake, such as one into its author's home directory, would
// bring files from outside the specs directory into a run. A specs directory may have no links (specs.ts refuses
// them), so a link here is skipped, not descended into. Nor may it have a .git, such as a clone left in an example,
// which git would take for a repository's, so the walk refuses one, rather than read it as files.
import { createHash } from 'node:crypto';
import { chmodSync, cpSync, existsSync, lstatSync, readFileSync, readlinkSync, statSync } from 'node:fs';
import { join } from 'node:path';

import fg from 'fast-glob';

import { gitEntryProblem, isGitEntry } from './git.ts';

/** What every walk of a specs directory's tree is given: hidden entries too, and no link followed */
export const WALK = { dot: true, followSymbolicLinks: false } as const;

/**
 * The .git entries under `directory`, directories or files, in any case, relative to it, with `/` between
 * directories, in order, leaving out any inside another, and any under `leftOut`, paths relative to `directory`,
 * which it doesn't walk into. fast-glob walks into a .git all the same: it can't skip a directory's contents and still
 * list the directory.
 */
export function gitEntriesUnder(directory: string, leftOut: readonly string[] = []): string[] {
    // .git in any case, by the pattern, so that the paths left out are matched in their own case, as git matches them
    return fg.sync('**/.[gG][iI][tT]', { ...WALK, cwd: directory, onlyFiles: false, caseSensitiveMatch: true, ignore: leftOut.map(path => `${ fg.escapePath(path) }/**`) })
        .filter(path => path.split('/').slice(0, -1).every(segment => ! isGitEntry(segment)))
        .sort();
}

/**
 * The paths of the real files under `directory`, at any depth, relative to it, with `/` between directories, in order.
 * It doesn't follow symbolic links, and leaves them out: neither a linked file nor anything under a linked directory is
 * listed. It throws at a .git, a directory or a file, in any case, and lists nothing for a directory that isn't there.
 */
export function filesUnder(directory: string): string[] {
    const [ git ] = gitEntriesUnder(directory);
    if (git !== undefined) {
        throw new Error(gitEntryProblem(join(directory, git)));
    }
    return fg.sync('**', { ...WALK, cwd: directory, onlyFiles: true }).sort();
}

/** A SHA-256 of a file, or of a directory's files: their paths, relative to it, and their contents. Like filesUnder, it leaves out the symbolic links under a directory, and throws at a .git. A path that isn't there hashes as nothing. */
export function hashOf(path: string): string {
    const hash = createHash('sha256');
    if (existsSync(path) && statSync(path).isFile()) {
        hash.update(readFileSync(path));
    }
    else if (existsSync(path)) {
        for (const file of filesUnder(path)) {
            hash.update(file).update('\0').update(readFileSync(join(path, file))).update('\0');
        }
    }
    return `sha256:${ hash.digest('hex') }`;
}

/** Each entry under `directory`, its path relative to it, and its kind, links not followed, sorted by code unit */
function entriesUnder(directory: string) {
    return fg.sync('**', { ...WALK, cwd: directory, onlyFiles: false, objectMode: true })
        .sort((one, other) => one.path < other.path ? -1 : one.path > other.path ? 1 : 0);
}

const modeOf = (path: string) => (lstatSync(path).mode & 0o7777).toString(8);

/**
 * A SHA-256 of `directory` and everything under it, as it is: its own kind and mode, each entry's path, kind and mode,
 * a file's contents, and where a link points, without following it. So it changes with any file, link or directory
 * added, removed or changed, its mode too, hidden ones too, as the harness's repository of a run would, were the agent
 * to write in it, and with the directory itself replaced by a link, which it doesn't follow either. A file counts by
 * its contents' own SHA-256, of a fixed length, so no file's contents can pass for other entries.
 */
export function fingerprintOf(directory: string): string {
    const hash = createHash('sha256');
    if (lstatSync(directory).isSymbolicLink()) {
        return `sha256:${ hash.update(`root link\0${ readlinkSync(directory) }\0`).digest('hex') }`;
    }
    hash.update(`root\0${ modeOf(directory) }\0`);
    for (const { path, dirent } of entriesUnder(directory)) {
        const location = join(directory, path);
        if (dirent.isSymbolicLink()) {
            hash.update(`link\0${ path }\0${ readlinkSync(location) }\0`);
        }
        else if (dirent.isFile()) {
            hash.update(`file\0${ path }\0${ modeOf(location) }\0${ createHash('sha256').update(readFileSync(location)).digest('hex') }\0`);
        }
        else {
            hash.update(`${ dirent.isDirectory() ? 'directory' : 'other' }\0${ path }\0${ modeOf(location) }\0`);
        }
    }
    return `sha256:${ hash.digest('hex') }`;
}

/**
 * Copies the directory `from`, with everything under it, to `to`, keeping its links as they are, and every mode as it
 * was: cpSync masks a copied file's mode with the umask, so a copy would have another fingerprint than its original.
 * It refuses a `from` that's a link, whose copy, a link too, could point somewhere else. It sets the modes of the files
 * and directories the copy has, as the copy has them, so it doesn't follow a link that something put in the copy, or
 * in place of it, while it copied, nor one that cpSync copied where `from` had a directory until it was copied. It
 * sets them deepest first, so a directory that can't be written any more has its own set last.
 */
export function copyTree(from: string, to: string): void {
    if (! lstatSync(from).isDirectory()) {
        throw new Error(`${ from } isn't a directory, so it isn't copied`);
    }
    cpSync(from, to, { recursive: true, verbatimSymlinks: true });
    if (! lstatSync(to).isDirectory()) {
        throw new Error(`${ to } isn't a directory once copied, so its modes aren't set`);
    }
    // cpSync copies files, directories and links only, so a named pipe or a socket has no copy to set
    for (const { path, dirent } of entriesUnder(to).reverse()) {
        if (dirent.isFile() || dirent.isDirectory()) {
            chmodSync(join(to, path), lstatSync(join(from, path)).mode & 0o7777);
        }
    }
    chmodSync(to, lstatSync(from).mode & 0o7777);
}

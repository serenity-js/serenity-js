// Walking a directory tree without following symbolic links. The harness copies and reads the specs directory's trees
// outside the checks' sandbox, so a link left in one by mistake, such as one into its author's home directory, would
// bring files from outside the specs directory into a run. A specs directory may have no links (specs.ts refuses
// them), so a link here is skipped, not descended into. Nor may it have a .git, such as a clone left in an example,
// which git would take for a repository's, so the walk refuses one, rather than read it as files.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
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

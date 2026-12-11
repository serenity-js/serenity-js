import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readlinkSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { copyTree, filesUnder, fingerprintOf, gitEntriesUnder, hashOf } from '../src/tree.ts';

describe('hashOf', () => {

    let copy: string;

    beforeEach(() => {
        copy = mkdtempSync(join(tmpdir(), 'skill-evaluator-hash-'));
        // a project's files
        mkdirSync(join(copy, 'spec', 'screenplay'), { recursive: true });
        writeFileSync(join(copy, 'package.json'), '{}\n');
        writeFileSync(join(copy, 'spec', 'screenplay', 'tasks.ts'), 'export const Add = 1;\n');
    });
    afterEach(() => rmSync(copy, { recursive: true, force: true }));

    it('changes when any file of a directory changes, however deep', () => {
        const before = hashOf(copy);
        writeFileSync(join(copy, 'spec', 'screenplay', 'tasks.ts'), 'changed\n');

        expect(hashOf(copy)).not.toBe(before);
    });

    it("changes when a file is renamed, though its contents don't", () => {
        const before = hashOf(copy);
        cpSync(join(copy, 'spec', 'screenplay', 'tasks.ts'), join(copy, 'spec', 'screenplay', 'renamed.ts'));
        rmSync(join(copy, 'spec', 'screenplay', 'tasks.ts'));

        expect(hashOf(copy)).not.toBe(before);
    });

    it("is the same for the same files, and says it's a SHA-256", () => {
        expect(hashOf(copy)).toBe(hashOf(copy));
        expect(hashOf(copy)).toMatch(/^sha256:[\da-f]{64}$/);
    });

    it('throws at a .git, at any depth, rather than read it as files', () => {
        mkdirSync(join(copy, 'spec', '.git'));

        expect(() => hashOf(copy)).toThrow(`${ join(copy, 'spec', '.git') } is a .git`);
    });

    it('hashes a single file too', () => {
        expect(hashOf(join(copy, 'package.json'))).toMatch(/^sha256:/);
    });
});

describe('filesUnder', () => {

    let root: string;
    let directory: string;

    beforeEach(() => {
        root = mkdtempSync(join(tmpdir(), 'skill-evaluator-files-under-'));
        directory = join(root, 'project');
        mkdirSync(join(directory, 'spec', 'screenplay'), { recursive: true });
        writeFileSync(join(directory, 'package.json'), '{}\n');
        writeFileSync(join(directory, '.env'), 'A=1\n');
        writeFileSync(join(directory, 'spec', 'screenplay', 'tasks.ts'), 'export const Add = 1;\n');
        mkdirSync(join(root, 'outside'));
        writeFileSync(join(root, 'outside', 'secret.txt'), 'secret\n');
    });
    afterEach(() => rmSync(root, { recursive: true, force: true }));

    it('lists the files at any depth, hidden ones too, relative to the directory, with / between directories, in order', () => {
        expect(filesUnder(directory)).toEqual([ '.env', 'package.json', 'spec/screenplay/tasks.ts' ]);
    });

    it('leaves out a linked file, anything under a linked directory, and a link that leads nowhere', () => {
        symlinkSync(join(root, 'outside', 'secret.txt'), join(directory, 'secret.txt'));
        symlinkSync(join(root, 'outside'), join(directory, 'spec', 'outside'));
        symlinkSync(join(root, 'nowhere'), join(directory, 'nowhere'));

        expect(filesUnder(directory)).toEqual([ '.env', 'package.json', 'spec/screenplay/tasks.ts' ]);
    });

    it('lists nothing in an empty directory', () => {
        mkdirSync(join(root, 'empty'));

        expect(filesUnder(join(root, 'empty'))).toEqual([]);
    });

    it.each([
        [ 'a .git directory', (at: string) => mkdirSync(join(at, '.git')) ],
        [ 'a .git file', (at: string) => writeFileSync(join(at, '.git'), 'gitdir: /elsewhere\n') ],
        [ 'a .GIT, in another case', (at: string) => mkdirSync(join(at, '.GIT')) ],
    ])('throws at %s, at any depth, naming it', (_, make) => {
        make(join(directory, 'spec', 'screenplay'));

        expect(() => filesUnder(directory)).toThrow(/spec[/\\]screenplay[/\\]\.git is a \.git/i);
    });
});

describe('gitEntriesUnder', () => {

    let root: string;

    beforeEach(() => {
        root = mkdtempSync(join(tmpdir(), 'skill-evaluator-git-entries-'));
        // NODE_MODULES alone: a file system that ignores case, as macOS's does, would take node_modules for the same directory
        for (const path of [ 'app/.git', 'NODE_MODULES/y/.GIT', 'src/.Git', 'lib/x/.git' ]) {
            mkdirSync(join(root, path), { recursive: true });
        }
    });
    afterEach(() => rmSync(root, { recursive: true, force: true }));

    it('lists the .git entries in any case, and leaves out those under the paths it is told to, as their case has them', () => {
        expect(gitEntriesUnder(root)).toEqual([ 'NODE_MODULES/y/.GIT', 'app/.git', 'lib/x/.git', 'src/.Git' ]);
        expect(gitEntriesUnder(root, [ 'node_modules', 'src', 'lib' ])).toEqual([ 'NODE_MODULES/y/.GIT', 'app/.git' ]);
    });
});

describe('fingerprintOf', () => {

    let root: string;

    beforeEach(() => {
        root = mkdtempSync(join(tmpdir(), 'skill-evaluator-fingerprint-'));
        mkdirSync(join(root, 'info'));
        writeFileSync(join(root, 'config'), '[core]\n');
        writeFileSync(join(root, '.hidden'), 'x\n');
    });
    afterEach(() => rmSync(root, { recursive: true, force: true }));

    it('is the same for the same entries, and changes with any file, hidden ones too', () => {
        const before = fingerprintOf(root);
        expect(fingerprintOf(root)).toBe(before);

        writeFileSync(join(root, '.hidden'), 'y\n');
        expect(fingerprintOf(root)).not.toBe(before);
    });

    it('changes with a link added, or where a link points, though it follows none', () => {
        const before = fingerprintOf(root);
        symlinkSync(join(root, 'config'), join(root, 'info', 'attributes'));
        const linked = fingerprintOf(root);
        expect(linked).not.toBe(before);

        rmSync(join(root, 'info', 'attributes'));
        symlinkSync(join(root, '.hidden'), join(root, 'info', 'attributes'));
        expect(fingerprintOf(root)).not.toBe(linked);
    });

    it('changes with an empty directory added', () => {
        const before = fingerprintOf(root);
        mkdirSync(join(root, 'refs'));

        expect(fingerprintOf(root)).not.toBe(before);
    });

    it("changes with a file's or a directory's mode", () => {
        chmodSync(join(root, 'config'), 0o755);
        const before = fingerprintOf(root);

        chmodSync(join(root, 'config'), 0o644);
        const file = fingerprintOf(root);
        expect(file).not.toBe(before);

        chmodSync(join(root, 'info'), 0o700);
        expect(fingerprintOf(root)).not.toBe(file);
    });

    it("changes with the directory's own mode, or the directory replaced by a link to one just like it", () => {
        const before = fingerprintOf(root);
        chmodSync(root, 0o777);
        expect(fingerprintOf(root)).not.toBe(before);
        chmodSync(root, 0o700);

        const moved = `${ root }-moved`;
        renameSync(root, moved);
        symlinkSync(moved, root);
        try {
            expect(fingerprintOf(root)).not.toBe(before);
        }
        finally {
            rmSync(root);
            renameSync(moved, root);
        }
    });

    it("tells two files from one whose contents spell out the other's entry", () => {
        const two = mkdtempSync(join(tmpdir(), 'skill-evaluator-fingerprint-'));
        const one = mkdtempSync(join(tmpdir(), 'skill-evaluator-fingerprint-'));
        try {
            writeFileSync(join(two, 'a.md'), 'A');
            writeFileSync(join(two, 'b.md'), 'B');
            writeFileSync(join(one, 'a.md'), 'A\0file\0b.md\0B');

            expect(fingerprintOf(one)).not.toBe(fingerprintOf(two));
        }
        finally {
            rmSync(two, { recursive: true, force: true });
            rmSync(one, { recursive: true, force: true });
        }
    });
});

describe('copyTree', () => {

    let root: string;

    beforeEach(() => {
        root = mkdtempSync(join(tmpdir(), 'skill-evaluator-copy-'));
    });
    afterEach(() => rmSync(root, { recursive: true, force: true }));

    it('copies a tree with every mode as it was, those the umask would mask too, and its links as they are', () => {
        const from = join(root, 'from');
        mkdirSync(join(from, 'shared'), { recursive: true });
        mkdirSync(join(from, 'private'));
        writeFileSync(join(from, 'shared', 'writable.md'), '# anyone\n', { mode: 0o666 });
        writeFileSync(join(from, 'private', 'secret.md'), '# me\n');
        symlinkSync('../shared/writable.md', join(from, 'private', 'link.md'));
        chmodSync(join(from, 'shared', 'writable.md'), 0o666);
        chmodSync(join(from, 'shared'), 0o777);
        chmodSync(join(from, 'private', 'secret.md'), 0o400);
        chmodSync(join(from, 'private'), 0o500);
        chmodSync(from, 0o750);
        try {
            copyTree(from, join(root, 'to'));

            expect(fingerprintOf(join(root, 'to'))).toBe(fingerprintOf(from));
            expect(lstatSync(join(root, 'to', 'shared', 'writable.md')).mode & 0o777).toBe(0o666);
            expect(readlinkSync(join(root, 'to', 'private', 'link.md'))).toBe('../shared/writable.md');
        }
        finally {
            chmodSync(join(from, 'private'), 0o700);
            if (existsSync(join(root, 'to', 'private'))) {
                chmodSync(join(root, 'to', 'private'), 0o700);
            }
        }
    });

    it('refuses to copy a link, changing no mode where its copy would point, which may not be where it points', () => {
        // the link points at the original from where it is, and at the victim from where its copy would be
        mkdirSync(join(root, 'original'), { mode: 0o755 });
        writeFileSync(join(root, 'original', 'id'), 'original\n');
        chmodSync(join(root, 'original', 'id'), 0o666);
        mkdirSync(join(root, 'elsewhere', 'original'), { recursive: true });
        writeFileSync(join(root, 'elsewhere', 'original', 'id'), 'secret\n');
        chmodSync(join(root, 'elsewhere', 'original', 'id'), 0o600);
        chmodSync(join(root, 'elsewhere', 'original'), 0o700);
        mkdirSync(join(root, 'projects'));
        symlinkSync('../original', join(root, 'projects', 'link'));
        mkdirSync(join(root, 'elsewhere', 'runs'));

        expect(() => copyTree(join(root, 'projects', 'link'), join(root, 'elsewhere', 'runs', 'r1'))).toThrow(`${ join(root, 'projects', 'link') } isn't a directory, so it isn't copied`);
        expect(lstatSync(join(root, 'elsewhere', 'original')).mode & 0o777).toBe(0o700);
        expect(lstatSync(join(root, 'elsewhere', 'original', 'id')).mode & 0o777).toBe(0o600);
    });
});

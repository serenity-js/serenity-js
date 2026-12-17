import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { filesUnder, gitEntriesUnder, hashOf } from '../src/tree.ts';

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
    ])('throws at %s, at any depth, naming it', (_, make) => {
        make(join(directory, 'spec', 'screenplay'));

        expect(() => filesUnder(directory)).toThrow(/spec[/\\]screenplay[/\\]\.git is a \.git/i);
    });
});

describe('gitEntriesUnder', () => {

    let root: string;

    beforeEach(() => {
        root = mkdtempSync(join(tmpdir(), 'skill-evaluator-git-entries-'));
        for (const path of [ 'app/.git', 'lib/x/.git' ]) {
            mkdirSync(join(root, path), { recursive: true });
        }
    });
    afterEach(() => rmSync(root, { recursive: true, force: true }));

    it('lists the .git entries, and leaves out those under the paths it is told to', () => {
        expect(gitEntriesUnder(root)).toEqual([ 'app/.git', 'lib/x/.git' ]);
        expect(gitEntriesUnder(root, [ 'lib' ])).toEqual([ 'app/.git' ]);
    });
});

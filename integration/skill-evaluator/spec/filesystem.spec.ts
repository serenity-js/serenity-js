import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { nodeFilesystem, writeJsonTo } from '../src/filesystem.ts';
import { MemoryFilesystem } from './memory-filesystem.ts';

describe('the filesystem', () => {

    describe('as Node.js has it', () => {

        let root: string;
        const filesystem = nodeFilesystem();

        beforeEach(() => {
            root = mkdtempSync(join(tmpdir(), 'skill-evaluator-filesystem-'));
        });
        afterEach(() => rmSync(root, { recursive: true, force: true }));

        it('writes a file with the directories it is in, reads it, and reads none that is not there', () => {
            filesystem.writeFile(join(root, 'a', 'b', 'file.txt'), 'content');

            expect(filesystem.readFile(join(root, 'a', 'b', 'file.txt'))).toBe('content');
            expect(filesystem.readFile(join(root, 'a', 'missing.txt'))).toBeUndefined();
        });

        it('copies a directory with what the filter takes, and removes it, whether or not it is there', () => {
            mkdirSync(join(root, 'from', '.git'), { recursive: true });
            writeFileSync(join(root, 'from', 'kept.txt'), 'kept');
            writeFileSync(join(root, 'from', '.git', 'HEAD'), 'ref');

            filesystem.copy(join(root, 'from'), join(root, 'to'), path => ! path.includes('.git'));

            expect(filesystem.exists(join(root, 'to', 'kept.txt'))).toBe(true);
            expect(filesystem.exists(join(root, 'to', '.git'))).toBe(false);
            filesystem.remove(join(root, 'to'));
            filesystem.remove(join(root, 'to'));
            expect(filesystem.exists(join(root, 'to'))).toBe(false);
        });

        it('makes a new temporary directory each time, and a directory that is there already stays as it is', () => {
            const one = filesystem.makeTemporaryDirectory('skill-evaluator-filesystem-');
            const other = filesystem.makeTemporaryDirectory('skill-evaluator-filesystem-');
            filesystem.writeFile(join(one, 'file.txt'), 'content');
            filesystem.makeDirectory(one);

            expect(one).not.toBe(other);
            expect(readFileSync(join(one, 'file.txt'), 'utf8')).toBe('content');
            rmSync(one, { recursive: true });
            rmSync(other, { recursive: true });
        });

        it('writes JSON as the harness writes every JSON file', () => {
            writeJsonTo(filesystem, join(root, 'value.json'), { a: [ 1 ] });

            expect(readFileSync(join(root, 'value.json'), 'utf8')).toBe('{\n  "a": [\n    1\n  ]\n}\n');
        });
    });

    describe.each([
        [ 'as Node.js has it', () => ({ filesystem: nodeFilesystem(), root: mkdtempSync(join(tmpdir(), 'skill-evaluator-filesystem-')) }) ],
        [ 'in memory', () => ({ filesystem: new MemoryFilesystem(), root: '/root' }) ],
    ])('%s, as the other has it', (_, made) => {

        let filesystem: ReturnType<typeof made>['filesystem'];
        let root: string;

        beforeEach(() => {
            ({ filesystem, root } = made());
        });
        afterEach(() => filesystem.remove(root));

        it('copies a directory with its empty directories, and an empty directory too', () => {
            filesystem.makeDirectory(join(root, 'from', 'empty'));
            filesystem.writeFile(join(root, 'from', 'kept.txt'), 'kept');
            filesystem.makeDirectory(join(root, 'nothing'));

            filesystem.copy(join(root, 'from'), join(root, 'to'));
            filesystem.copy(join(root, 'nothing'), join(root, 'also-nothing'));

            expect(filesystem.exists(join(root, 'to', 'empty'))).toBe(true);
            expect(filesystem.readFile(join(root, 'to', 'kept.txt'))).toBe('kept');
            expect(filesystem.exists(join(root, 'also-nothing'))).toBe(true);
        });
    });
});

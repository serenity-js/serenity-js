import type * as Fs from 'node:fs';
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { copyTree } from '../src/tree.ts';

// What a process an earlier run's agent left behind could do while the prepared project is copied: replace a
// directory in the copy, or the copy itself, with a link, once cpSync has copied it
const swapped = vi.hoisted(() => ({ path: undefined as string | undefined, target: '' }));
vi.mock('node:fs', async original => {
    const fs = await original<typeof Fs>();
    return {
        ...fs,
        cpSync: (from: string, to: string, options: object) => {
            fs.cpSync(from, to, options);
            if (swapped.path !== undefined) {
                fs.rmSync(join(to, swapped.path), { recursive: true });
                fs.symlinkSync(swapped.target, join(to, swapped.path));
            }
        },
    };
});

describe('copyTree, while something changes its copy', () => {

    let root: string;

    beforeEach(() => {
        root = mkdtempSync(join(tmpdir(), 'skill-evaluator-copy-race-'));
        mkdirSync(join(root, 'from', 'skills'), { recursive: true });
        writeFileSync(join(root, 'from', 'skills', 'id'), '# a skill\n');
        chmodSync(join(root, 'from', 'skills', 'id'), 0o666);
        chmodSync(join(root, 'from', 'skills'), 0o777);
        chmodSync(join(root, 'from'), 0o777);
        // with the same paths as the copy, so a walk through a link to it would set their modes
        mkdirSync(join(root, 'victim', 'skills'), { recursive: true });
        writeFileSync(join(root, 'victim', 'skills', 'id'), 'secret\n');
        chmodSync(join(root, 'victim', 'skills', 'id'), 0o600);
        chmodSync(join(root, 'victim', 'skills'), 0o700);
        chmodSync(join(root, 'victim'), 0o700);
    });
    afterEach(() => {
        swapped.path = undefined;
        rmSync(root, { recursive: true, force: true });
    });

    const victimModes = () => [ 'victim', 'victim/skills', 'victim/skills/id' ].map(path => lstatSync(join(root, path)).mode & 0o777);

    it('sets no mode through a link in the copy, where the original has a directory', () => {
        Object.assign(swapped, { path: 'skills', target: '../victim/skills' });

        copyTree(join(root, 'from'), join(root, 'to'));

        expect(victimModes()).toEqual([ 0o700, 0o700, 0o600 ]);
    });

    it('refuses a copy that is a link, setting no mode through it', () => {
        Object.assign(swapped, { path: '.', target: join(root, 'victim') });

        expect(() => copyTree(join(root, 'from'), join(root, 'to'))).toThrow(`${ join(root, 'to') } isn't a directory once copied, so its modes aren't set`);
        expect(victimModes()).toEqual([ 0o700, 0o700, 0o600 ]);
    });
});

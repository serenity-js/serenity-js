import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { run } from '../src/child-processes.ts';
import { commitOf } from '../src/git.ts';

describe("a directory's commit", () => {

    let root: string;
    const git = (cwd: string, ...args: string[]) => execFileSync('git', [ '-c', 'user.name=someone', '-c', 'user.email=someone@localhost', '-c', 'commit.gpgsign=false', ...args ], {
        cwd, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
    }).trim();

    beforeEach(() => {
        root = mkdtempSync(join(tmpdir(), 'skill-evaluator-git-'));
        mkdirSync(join(root, 'repository', 'specs'), { recursive: true });
        mkdirSync(join(root, 'elsewhere'));
        git(join(root, 'repository'), 'init', '--quiet');
        git(join(root, 'repository'), 'commit', '--quiet', '--allow-empty', '--message', 'one');
    });
    afterEach(() => rmSync(root, { recursive: true, force: true }));

    it("is the HEAD of the repository it's in, at its top or in a directory of it", () => {
        const head = git(join(root, 'repository'), 'rev-parse', 'HEAD');
        const commit = commitOf(run, { PATH: process.env.PATH });

        expect(commit(join(root, 'repository'))).toBe(head);
        expect(commit(join(root, 'repository', 'specs'))).toBe(head);
    });

    it('is the commit an abbreviated one stands for, in full, and none for one the repository has no commit of', () => {
        const head = git(join(root, 'repository'), 'rev-parse', 'HEAD');
        const commit = commitOf(run, { PATH: process.env.PATH });

        expect(commit(join(root, 'repository'), head.slice(0, 7))).toBe(head);
        expect(commit(join(root, 'repository'), 'f'.repeat(40))).toBeUndefined();
    });

    it('takes the revision as one, never as an option, whatever it starts with', () => {
        const given: string[][] = [];
        const recording = (command: string, args: string[]) => (given.push(args), '');

        commitOf(recording, {})(root, '--output=/tmp/x');

        expect(given[0].slice(-2)).toEqual([ '--end-of-options', '--output=/tmp/x^{commit}' ]);
    });

    it('is none in a repository without a commit yet', () => {
        git(join(root, 'elsewhere'), 'init', '--quiet');

        expect(commitOf(run, { PATH: process.env.PATH })(join(root, 'elsewhere'))).toBeUndefined();
    });

    it("is none for a directory that isn't in a repository, whatever GIT_DIR the harness's environment names", () => {
        const commit = commitOf(run, { PATH: process.env.PATH, GIT_DIR: join(root, 'repository', '.git') });

        expect(commit(join(root, 'elsewhere'))).toBeUndefined();
    });
});

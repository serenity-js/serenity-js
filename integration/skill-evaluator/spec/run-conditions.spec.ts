import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { run } from '../src/child-processes.ts';
import { Conditions } from '../src/results/schemas.ts';
import { gitDirectoryDiff } from '../src/rules.ts';
import { RunConditions, type RunConditionsDependencies } from '../src/run-conditions.ts';
import { Specs } from '../src/specs.ts';
import { MemoryFilesystem } from './memory-filesystem.ts';

const FIXTURE = join(import.meta.dirname, 'fixtures', 'specs');
const specs = Specs.read(FIXTURE, gitDirectoryDiff(run));

const root = '/Users/someone/Projects/serenity-js';
const lockfile = '/out/lockfiles/greeter-template/package-lock.json';
const commit = (digit: string) => digit.repeat(40);
const sha = (path: string) => `sha256:${ Buffer.from(path).toString('hex').padEnd(64, '0').slice(0, 64) }`;

/** The saved lockfile: two of the packed packages, installed from their tarballs, and two packages from the registry */
const savedLockfile = JSON.stringify({
    packages: {
        '': { name: 'greeter' },
        'node_modules/@serenity-js/core': { resolved: 'file:../../tarballs/serenity-js-core-3.0.0.tgz', integrity: 'sha512-core' },
        'node_modules/@serenity-js/mocha': { resolved: 'file:../../tarballs/serenity-js-mocha-3.0.0.tgz', integrity: 'sha512-mocha' },
        'node_modules/@serenity-js/assertions': { resolved: 'https://registry.npmjs.org/@serenity-js/assertions/-/assertions-3.0.0.tgz', integrity: 'sha512-registry' },
        'node_modules/mocha': { resolved: 'https://registry.npmjs.org/mocha/-/mocha-11.0.0.tgz', integrity: 'sha512-mocha-itself' },
    },
});

describe("what a results directory's runs evaluated", () => {

    const conditions = (overrides: Partial<RunConditionsDependencies> = {}) => {
        const filesystem = new MemoryFilesystem();
        filesystem.writeFile(lockfile, savedLockfile);
        return new RunConditions({
            commitOf: directory => directory === root ? commit('9') : directory === FIXTURE ? commit('5') : undefined,
            hashOf: sha,
            filesystem,
            ...overrides,
        });
    };
    const evaluated = {
        root,
        commit: commit('9'),
        specs,
        cases: [ 'greet-a-visitor' ],
        template: { repository: 'https://github.com/example/greeter-template', commit: commit('1') },
        lockfile: { template: 'greeter-template', path: lockfile },
        skillDirectories: [ `${ root }/packages/core/skills`, `${ root }/packages/mocha/skills` ],
        skillsShipped: true,
        port: 4170,
        agents: { kiro: { model: 'claude-sonnet-5.5', version: 'kiro-cli 3.5.0' }, copilot: { model: 'auto', version: '1.0.114' } },
        thresholds: { minPairs: 10, minLoadingPercent: 80, conventionsAllowancePoints: 5 },
    };

    it("are the packages, as the monorepo's commit and the lockfile have them, the skills they ship, the specs, the template, the local API server, the agents and the verdict's thresholds", () => {
        const recorded = conditions().of(evaluated);

        expect(recorded).toEqual({
            packages: {
                commit: commit('9'),
                tarballs: { '@serenity-js/core': 'sha512-core', '@serenity-js/mocha': 'sha512-mocha' },
            },
            skills: { shipped: true, hash: expect.stringMatching(/^sha256:[\da-f]{64}$/) },
            specs: {
                commit: commit('5'),
                cases: { 'greet-a-visitor': { request: specs.requestHashes(sha)['greet-a-visitor'], rules: sha(join(FIXTURE, 'rules')) } },
            },
            templates: { 'https://github.com/example/greeter-template': commit('1') },
            lockfiles: { 'greeter-template': sha(lockfile) },
            apiServer: { port: 4170 },
            agents: { kiro: { model: 'claude-sonnet-5.5', version: 'kiro-cli 3.5.0' }, copilot: { model: 'auto', version: '1.0.114' } },
            verdict: { minPairs: 10, minLoadingPercent: 80, conventionsAllowancePoints: 5 },
        });
        expect(Conditions.safeParse(recorded).success).toBe(true);
    });

    it("say whether the packages shipped their skills, with the same hash of the skills they'd ship either way, so the two conditions compare", () => {
        const without = conditions().of({ ...evaluated, skillsShipped: false }).skills;

        expect(without).toEqual({ shipped: false, hash: conditions().of(evaluated).skills.hash });
    });

    it('hash the skills by what each package ships, so another package, or another skill, gives another hash', () => {
        const hashOf = (skillDirectories: string[], hashes = sha) => conditions({ hashOf: hashes }).of({ ...evaluated, skillDirectories }).skills.hash;

        expect(hashOf(evaluated.skillDirectories)).toBe(hashOf([ ...evaluated.skillDirectories ].reverse()));
        expect(hashOf([ `${ root }/packages/core/skills` ])).not.toBe(hashOf(evaluated.skillDirectories));
        expect(hashOf(evaluated.skillDirectories, path => path.endsWith('mocha/skills') ? sha('another skill') : sha(path))).not.toBe(hashOf(evaluated.skillDirectories));
    });

    it("name no commit of specs that aren't in a repository", () => {
        expect(conditions({ commitOf: directory => directory === root ? commit('9') : undefined }).of(evaluated).specs.commit).toBeNull();
    });

    it('name the monorepo by its commit alone, not by where it is, so the results name nobody', () => {
        expect(JSON.stringify(conditions().of(evaluated))).not.toContain('someone');
    });

    it("refuse a monorepo that isn't at a commit, which conditions.json names the packages by", () => {
        expect(conditions({ commitOf: () => undefined }).commitProblems(root)).toEqual([ `the monorepo, ${ root }, isn't at a commit: conditions.json names the commit the packages were packed from` ]);
        expect(conditions().commitProblems(root)).toEqual([]);
    });

    it('refuse conditions their schema would refuse to read back, such as an abbreviated commit', () => {
        expect(() => conditions().of({ ...evaluated, template: { ...evaluated.template, commit: '0123456' } })).toThrow(/templates.*a commit, as 40 hex digits/);
    });

    it("refuse a lockfile the project's preparation didn't save, or that isn't JSON, naming it", () => {
        expect(() => conditions({ filesystem: new MemoryFilesystem() }).of(evaluated)).toThrow(`${ lockfile } isn't there: the project's preparation saves it`);

        const truncated = new MemoryFilesystem();
        truncated.writeFile(lockfile, savedLockfile.slice(0, 40));
        expect(() => conditions({ filesystem: truncated }).of(evaluated)).toThrow(`${ lockfile } isn't JSON`);
    });
});

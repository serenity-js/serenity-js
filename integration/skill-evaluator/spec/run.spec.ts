import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { StartAgent } from '../src/agent-runs.ts';
import { ToolDirectories } from '../src/agent-tools.ts';
import { NOT_INSTALLED } from '../src/agents/index.ts';
import { ApiServers, type ServerRequest } from '../src/api-server.ts';
import { installingSaid, preparedProjects, type RunArguments, runCases, type RunCasesDependencies, runTemporaryDirectory } from '../src/commands/run.ts';
import { type Config, workspaceRoot } from '../src/config.ts';
import { nodeFilesystem } from '../src/filesystem.ts';
import type { Randomness } from '../src/plan.ts';
import { shippedSkillDirectories } from '../src/project.ts';
import { ResultsDirectory } from '../src/results/results-directory.ts';
import { StopsTheEvaluation } from '../src/run-scoring.ts';
import type { ProjectName } from '../src/work.ts';
import { fakeDaemons } from './fake-daemon.ts';

const FIXTURE = join(import.meta.dirname, 'fixtures', 'specs');
const template = { name: 'greeter', scripts: { test: 'cross-env GREETINGS_API=https://api.example.com mocha' } };
const config: Config = { models: { kiro: 'claude-sonnet-5.5', copilot: 'auto' }, apiServer: { port: 4170 }, runTimeoutMinutes: 30, testTimeoutMinutes: 10, verdict: { minPairs: 10, minLoadingPercent: 80, conventionsAllowancePoints: 5 } };

/** Randomness that gives the IDs it's given, in turn, and shuffles by reversing */
const scripted = (ids: string[]): Randomness => {
    let next = 0;
    return { id: () => ids[next++], shuffled: items => [ ...items ].reverse() };
};

describe("a run's temporary directory", () => {

    it("is in the system's, named by the run, short enough that a socket in it is too, as macOS needs its 104 bytes at most", () => {
        const system = '/var/folders/xx/0123456789abcdefghijklmnopqrst/T/';
        const directory = runTemporaryDirectory(system, 'aaaa0001');

        expect(directory).toBe('/var/folders/xx/0123456789abcdefghijklmnopqrst/T/skill-evaluator-aaaa0001');
        // as tsx names its pipe, in <TMPDIR>/tsx-<uid>/<pid>.pipe
        expect(`${ directory }/tsx-501/12345.pipe`.length).toBeLessThanOrEqual(104);
    });
});

describe('what run says as it prepares the project', () => {

    it('names the packages whose skills it installs, and says when the packages ship none, as a clone from before they had skills does', () => {
        const template = { directory: '/templates/mocha', commit: 'abc1234' };

        expect(installingSaid(template, [ '/clone/packages/core/skills', '/clone/packages/rest/skills' ]))
            .toBe('installing the packages into a copy of /templates/mocha, at abc1234, with the skills core and rest ship');
        expect(installingSaid(template, [ '/clone/packages/core/skills' ])).toBe('installing the packages into a copy of /templates/mocha, at abc1234, with the skills core ships');
        expect(installingSaid(template, [ '/clone/packages/core/skills', '/clone/packages/mocha/skills', '/clone/packages/rest/skills' ]))
            .toBe('installing the packages into a copy of /templates/mocha, at abc1234, with the skills core, mocha and rest ship');
        expect(installingSaid(template, [])).toBe('installing the packages into a copy of /templates/mocha, at abc1234: none of them ships a skill');
    });
});

describe("each condition's project", () => {

    let root: string;
    let done: string[];
    const template = { directory: '/templates/mocha', commit: 'abc1234' };
    const packed = { tarballs: { '@serenity-js/core': '/work/tarballs/packed/serenity-js-core-3.0.0.tgz' } };

    beforeEach(() => {
        root = mkdtempSync(join(tmpdir(), 'skill-evaluator-projects-'));
        done = [];
    });
    afterEach(() => rmSync(root, { recursive: true, force: true }));

    const projects = () => preparedProjects({ work: '/work' }, () => undefined, {
        checkCommit: () => undefined,
        pack: (from, work) => {
            done.push(`pack ${ from.directory } at ${ from.commit } in ${ work }`);
            return packed;
        },
        prepare: (_template, tarballs, _work, savedLockfile, { name }) => {
            done.push(`prepare ${ name } ${ Object.values(tarballs).join() }${ existsSync(savedLockfile) ? ` from ${ readFileSync(savedLockfile, 'utf8') }` : '' }`);
            if (! existsSync(savedLockfile)) {
                mkdirSync(dirname(savedLockfile), { recursive: true });
                writeFileSync(savedLockfile, `the ${ name } lockfile`);
            }
            return `/work/projects/${ name }/project`;
        },
    });

    it('packs the packages once, and installs the project without skills from the same tarballs and the lockfile the project with skills saved, so both get the same third-party versions', () => {
        const prepare = projects();

        prepare('with-skills', template, join(root, 'with-skills', 'package-lock.json'));
        prepare('without-skills', template, join(root, 'without-skills', 'package-lock.json'));

        expect(done).toEqual([
            'pack /templates/mocha at abc1234 in /work',
            'prepare with-skills /work/tarballs/packed/serenity-js-core-3.0.0.tgz',
            'prepare without-skills /work/tarballs/packed/serenity-js-core-3.0.0.tgz from the with-skills lockfile',
        ]);
        expect(readFileSync(join(root, 'without-skills', 'package-lock.json'), 'utf8')).toBe(readFileSync(join(root, 'with-skills', 'package-lock.json'), 'utf8'));
    });

    it('keeps the lockfile the project without skills saved already, as on a run that stopped while it prepared, rather than copy the other again', () => {
        const saved = join(root, 'without-skills', 'package-lock.json');
        mkdirSync(dirname(saved), { recursive: true });
        writeFileSync(saved, 'the without-skills lockfile');
        const prepare = projects();

        prepare('with-skills', template, join(root, 'with-skills', 'package-lock.json'));
        prepare('without-skills', template, saved);

        expect(done.at(-1)).toBe('prepare without-skills /work/tarballs/packed/serenity-js-core-3.0.0.tgz from the without-skills lockfile');
    });

    it('resolves the dependencies of the project without skills itself when there is no project with skills', () => {
        projects()('without-skills', template, join(root, 'without-skills', 'package-lock.json'));

        expect(done).toEqual([ 'pack /templates/mocha at abc1234 in /work', 'prepare without-skills /work/tarballs/packed/serenity-js-core-3.0.0.tgz' ]);
    });

    it('prepares the project without skills with no skill directories to link, and the project with skills with those the packages ship', () => {
        const skillDirectories: Array<[ string, readonly string[] ]> = [];
        const prepare = preparedProjects({ work: '/work' }, () => undefined, {
            checkCommit: () => undefined,
            pack: () => packed,
            prepare: (_template, _tarballs, _work, _lockfile, { name, skillDirectories: directories }) => {
                skillDirectories.push([ name, directories ]);
                return `/work/projects/${ name }/project`;
            },
        });

        prepare('with-skills', template, join(root, 'with-skills', 'package-lock.json'));
        prepare('without-skills', template, join(root, 'without-skills', 'package-lock.json'));

        expect(skillDirectories).toEqual([ [ 'with-skills', shippedSkillDirectories(workspaceRoot) ], [ 'without-skills', [] ] ]);
    });
});

// These specs run the whole command: up to 9 runs, each copying the prepared project and starting about 13 git
// processes, for its repositories, its diff and the change the rules score, besides the git diffs of the rules'
// examples, as the specs directory is read. Locally each takes up to 2 s, but on CI's macOS runners they took up to
// 7.8 s, slowest for the first of them and while other spec files ran alongside, so they get 30 s rather than vitest's 5
describe('the run command', { timeout: 30_000 }, () => {

    let root: string;
    let specs: string;
    let args: RunArguments;
    let prepared: Array<{ condition: ProjectName, template: { directory: string, commit: string }, lockfile: string }>;
    let started: Array<{ command: string, cwd: string, env: NodeJS.ProcessEnv }>;
    let serverLogs: string[];
    let checks: string[];
    /** The harness's checks of the runs, tsc and npm test, each with the run it checked */
    let checked: string[];

    let requests: ServerRequest[];
    /** What the local API server logs of a request, as the agent's npm test makes one, or the harness's probe */
    const request = (probe = false): ServerRequest => ({ at: new Date().toISOString(), method: 'GET', path: '/v4/?expr=2%2B2', probe });

    /**
     * A stream in which the agent ran the project's tests, as either agent's adapter reads it, and scores it: Kiro's
     * with the model config.json pins, and Copilot's, whose pin is auto, with its result record
     */
    const testedStream = `${ [
        { type: 'runStarted', data: { payloadSchema: 'acp' } },
        { type: 'sessionUpdate', data: { update: { sessionUpdate: 'config_option_update', configOptions: [ { id: 'model', currentValue: 'claude-sonnet-5.5' } ] } } },
        { type: 'sessionUpdate', data: { update: { sessionUpdate: 'tool_call', toolCallId: 't', kind: 'execute', status: 'completed', rawInput: { command: 'npm test' } } } },
        { type: 'tool.execution_start', data: { toolCallId: 't', toolName: 'bash', arguments: { command: 'npm test' } } },
        { type: 'tool.execution_complete', data: { toolCallId: 't', success: true } },
        { type: 'result', usage: { premiumRequests: 1 } },
    ].map(event => JSON.stringify(event)).join('\n') }\n`;
    const fixture = (name: string) => readFileSync(join(import.meta.dirname, 'fixtures', name), 'utf8');

    const agent: StartAgent = async (command, _args, { cwd, env, stdout, stderr }) => {
        started.push({ command, cwd, env });
        writeFileSync(stdout, testedStream);
        writeFileSync(stderr, '');
        // a change, as a run that did its work has, so its outcome isn't no-change
        writeFileSync(join(cwd, 'changed-by-the-agent.ts'), 'export {};\n');
        requests.push(request());
        return { exitCode: 0, durationMs: 1, timedOut: false };
    };

    /** The results of a condition of the evaluation, with skills unless it's said */
    const resultsOf = (condition: ProjectName = 'with-skills') => new ResultsDirectory(join(args.out, condition), nodeFilesystem());

    // what the local API server says of why it stopped, once it has, as ApiServer's stopped() does
    let serverStopped: string | undefined;

    const dependencies = (overrides: Partial<RunCasesDependencies> = {}): RunCasesDependencies => ({
        config,
        host: { PATH: '/usr/bin:/bin', HOME: '/no-such-home/user', KIRO_API_KEY: 'kiro-key', COPILOT_GITHUB_TOKEN: 'github_pat_1' },
        userHome: join(root, 'user-home'),
        prepare: (condition, from, lockfile) => {
            checks.push('prepare');
            prepared.push({ condition, template: from, lockfile });
            const project = join(root, 'prepared', condition);
            mkdirSync(join(project, 'node_modules'), { recursive: true });
            writeFileSync(join(project, 'package.json'), `${ JSON.stringify(template, null, 2) }\n`);
            mkdirSync(dirname(lockfile), { recursive: true });
            writeFileSync(lockfile, JSON.stringify({ packages: { 'node_modules/@serenity-js/core': { resolved: 'file:../tarballs/serenity-js-core.tgz', integrity: 'sha512-core' } } }));
            return project;
        },
        withServer: (log, use) => (serverLogs.push(log), use({ port: 4170, urls: { mathjs: 'http://127.0.0.1:4170/v4/', frankfurter: 'http://127.0.0.1:4170/v1' }, requests: () => [ ...requests ], stopped: () => serverStopped, answeringWrongly: async (_, answering) => answering() })),
        tools: ToolDirectories.of([ '/no-such-home/user/.nvm/versions/node/v24.11.0' ], '/no-such-home/user'),
        temporaryDirectory: id => join(root, 'tmp', id),
        startAgent: agent,
        versionOf: agent => `${ agent } 1.0.0`,
        // the monorepo at its HEAD, and the template's commit, as the projects name it, in full
        commitOf: (directory, revision = 'HEAD') => directory === workspaceRoot && revision === 'HEAD' ? '9'.repeat(40)
            : directory === args.template && '0123456789abcdef0123456789abcdef01234567'.startsWith(revision) ? '0123456789abcdef0123456789abcdef01234567' : undefined,
        hashOf: path => `sha256:${ createHash('sha256').update(path).digest('hex') }`,
        locate: () => undefined,
        checkPort: async () => {
            checks.push('port');
        },
        checks: (command, checkArgs, { cwd, logFile }) => {
            checked.push(`${ command } ${ checkArgs.join(' ') } in ${ cwd.split('/').at(-1) }`);
            writeFileSync(logFile, '');
            return { exitCode: 0, log: '', sandboxed: true };
        },
        checksSandboxProblems: () => [],
        probe: async () => [],
        randomness: scripted([ 'aaaa0001', 'aaaa0002', 'aaaa0003', 'aaaa0004' ]),
        filesystem: nodeFilesystem(),
        log: () => undefined,
        ...overrides,
    });

    beforeEach(() => {
        serverStopped = undefined;
        root = mkdtempSync(join(tmpdir(), 'skill-evaluator-run-'));
        specs = join(root, 'specs');
        cpSync(FIXTURE, specs, { recursive: true });
        mkdirSync(join(root, 'user-home'));
        args = { specs, out: join(root, 'out'), template: join(root, 'template'), work: join(root, 'work'), agents: [ 'kiro', 'copilot' ], repeats: 2, cases: undefined, conditions: [ 'with-skills' ] };
        prepared = [];
        started = [];
        serverLogs = [];
        requests = [];
        checks = [];
        checked = [];
    });
    afterEach(() => rmSync(root, { recursive: true, force: true }));

    it('runs every case by every agent it is given, as many times as it is repeated, in the order of the plan it saves', async () => {
        await runCases(args, dependencies());

        const plan = resultsOf().plan()!;
        expect(plan.map(({ case: name, agent, repeat, order }) => `${ order } ${ name } ${ agent } ${ repeat }`)).toEqual([
            '1 greet-a-visitor copilot 2', '2 greet-a-visitor copilot 1', '3 greet-a-visitor kiro 2', '4 greet-a-visitor kiro 1',
        ]);
        expect(serverLogs).toEqual([ join(args.out, 'server.jsonl') ]);
        expect(started.map(({ command, cwd }) => `${ command } ${ cwd.split('/').at(-1) }`)).toEqual([
            'copilot aaaa0001', 'copilot aaaa0002', 'kiro-cli aaaa0003', 'kiro-cli aaaa0004',
        ]);
        expect(plan.every(({ id }) => existsSync(resultsOf().run(id).stream))).toBe(true);
    });

    describe("ends with the comparison's verdict, from an agent that behaves in each condition as a criterion needs", () => {

        const shipped = join('node_modules', '@example', 'greetings', 'skills', 'writing-greetings', 'SKILL.md');
        /** What the agent does in a condition: whether it reads the skill, its change passes the checks, and it compares strictly */
        interface Behaviour { reads: boolean, correct: boolean, strict: boolean }
        const good: Behaviour = { reads: true, correct: true, strict: true };
        const unskilled: Behaviour = { ...good, reads: false };
        const read = JSON.stringify({ type: 'sessionUpdate', data: { update: { sessionUpdate: 'tool_call', toolCallId: 'r', kind: 'read', status: 'completed', rawInput: { path: '.kiro/skills/writing-greetings/SKILL.md' } } } });

        /** The runs' dependencies, the packages shipping the skill with skills only, and the agent and its checks behaving as given */
        const behaving = (withSkills: Behaviour, withoutSkills: Behaviour, minPairs = 2) => {
            // the condition with skills is the one whose packages ship it, in the run's copy of the project too
            const inCondition = (cwd: string) => existsSync(join(cwd, shipped)) ? withSkills : withoutSkills;
            return dependencies({
                config: { ...config, verdict: { ...config.verdict, minPairs } },
                prepare: (condition, from, lockfile) => {
                    const project = dependencies().prepare(condition, from, lockfile);
                    if (condition === 'with-skills') {
                        mkdirSync(join(project, dirname(shipped)), { recursive: true });
                        writeFileSync(join(project, shipped), '# Writing greetings\n');
                    }
                    return project;
                },
                startAgent: async (command, agentArgs, options) => {
                    const finished = await agent(command, agentArgs, options);
                    const behaviour = inCondition(options.cwd);
                    writeFileSync(options.stdout, behaviour.reads ? `${ testedStream }${ read }\n` : testedStream);
                    writeFileSync(join(options.cwd, 'greeting.ts'), `export const isAnonymous = (name: string) => name ${ behaviour.strict ? '===' : '==' } '';\n`);
                    return finished;
                },
                checks: (command, checkArgs, { cwd, logFile }) => {
                    writeFileSync(logFile, '');
                    return { exitCode: inCondition(cwd).correct ? 0 : 1, log: '', sandboxed: true };
                },
            });
        };
        const both = (): RunArguments => ({ ...args, agents: [ 'kiro' ], repeats: 2, conditions: [ 'with-skills', 'without-skills' ] });
        const comparison = () => JSON.parse(readFileSync(join(args.out, 'comparison.json'), 'utf8'));

        it('passes when the runs with skills read the skill their case needs, and are as correct, and follow the conventions as well, as those without', async () => {
            await runCases(both(), behaving(good, unskilled));

            expect(comparison()).toMatchObject({
                byAgent: { kiro: { pairs: 2, verdict: { verdict: 'pass', pairs: 2, failed: [] } } },
                overall: { verdict: 'pass', pairs: 2, failed: [] },
                thresholds: { minPairs: 2, minLoadingPercent: 80, conventionsAllowancePoints: 5 },
            });
            expect(readFileSync(join(args.out, 'comparison.md'), 'utf8')).toContain('| overall | 2 | pass |');
        });

        it("records the thresholds it decided by in both conditions' conditions.json, as config.json sets them", async () => {
            await runCases(both(), behaving(good, unskilled));

            expect([ resultsOf('with-skills').conditions()!.verdict, resultsOf('without-skills').conditions()!.verdict ])
                .toEqual([ { minPairs: 2, minLoadingPercent: 80, conventionsAllowancePoints: 5 }, { minPairs: 2, minLoadingPercent: 80, conventionsAllowancePoints: 5 } ]);
        });

        it.each([
            [ "the runs with skills don't read the skill their case needs", { ...good, reads: false }, unskilled,
                'loading passed in 0 of the 2 runs whose case needs a skill file the packages ship, 0%, 80 points below the 80% it needs' ],
            [ 'fewer of the runs with skills are correct', { ...good, correct: false }, unskilled, '0 correct runs with skills, 2 without: 2 fewer' ],
            [ 'the runs with skills pass the pattern rules less often', { ...good, strict: false }, unskilled,
                // of its two rules that apply, strict-equality fails and const-over-let passes
                'the pattern rules passed 50% of the times they applied with skills (2 of 4), 100% without (4 of 4): 50 points lower, 45 more than the 5 it allows' ],
        ])('fails when %s, naming the criterion, without failing the run command', async (_, withSkills, withoutSkills, failure) => {
            await expect(runCases(both(), behaving(withSkills, withoutSkills))).resolves.toBeUndefined();

            expect(comparison().overall).toEqual({ verdict: 'fail', pairs: 2, failed: [ failure ], undecided: [] });
            expect([ existsSync(join(args.out, 'with-skills', 'summary.json')), existsSync(join(args.out, 'without-skills', 'summary.json')) ]).toEqual([ true, true ]);
            expect(readFileSync(join(args.out, 'comparison.md'), 'utf8')).toContain(`- **overall** fails: ${ failure }.`);
        });

        it('is too small to decide with fewer pairs of runs than config.json asks for, whatever the runs did', async () => {
            await expect(runCases(both(), behaving({ ...good, correct: false }, unskilled, 10))).resolves.toBeUndefined();

            expect(comparison().overall).toEqual({ verdict: 'too small to decide', pairs: 2, failed: [], undecided: [ '2 pairs of runs, fewer than the 10 it needs' ] });
        });

        it("says the verdict once the runs are done, as a finding, where it's written", async () => {
            const logged: string[] = [];

            await runCases(both(), { ...behaving({ ...good, correct: false }, unskilled), log: message => logged.push(message) });

            expect(logged).toContain(`the comparison's verdict, in ${ join(args.out, 'comparison.md') }: kiro fail, overall fail`);
        });
    });

    describe('with both conditions, with skills and without', () => {

        const bothConditions = (): RunArguments => ({ ...args, agents: [ 'kiro' ], repeats: 1, conditions: [ 'with-skills', 'without-skills' ] });

        it('runs each case, agent and repeat in both, one after the other, from a project prepared for each, with each condition in a results directory of its own', async () => {
            await runCases(bothConditions(), dependencies());

            expect(prepared.map(({ condition, lockfile }) => `${ condition } ${ lockfile }`)).toEqual([
                `with-skills ${ join(args.out, 'with-skills', 'lockfiles', 'greeter-template', 'package-lock.json') }`,
                `without-skills ${ join(args.out, 'without-skills', 'lockfiles', 'greeter-template', 'package-lock.json') }`,
            ]);
            expect(started.map(({ cwd }) => cwd.split('/').at(-1))).toEqual([ 'aaaa0001', 'aaaa0002' ]);
            expect([ resultsOf('with-skills').plan(), resultsOf('without-skills').plan() ]).toEqual([
                [ { id: 'aaaa0001', case: 'greet-a-visitor', agent: 'kiro', repeat: 1, order: 1 } ],
                [ { id: 'aaaa0002', case: 'greet-a-visitor', agent: 'kiro', repeat: 1, order: 2 } ],
            ]);
            expect([ resultsOf('with-skills').hasResult('aaaa0001'), resultsOf('without-skills').hasResult('aaaa0002') ]).toEqual([ true, true ]);
            expect(serverLogs).toEqual([ join(args.out, 'server.jsonl') ]);
        });

        it('prepares the project with skills first, whichever condition goes first, so the project without skills can install from its lockfile', async () => {
            await runCases({ ...bothConditions(), conditions: [ 'without-skills', 'with-skills' ] }, dependencies());

            expect(prepared.map(({ condition }) => condition)).toEqual([ 'with-skills', 'without-skills' ]);
            expect(resultsOf('without-skills').plan()!.map(({ order }) => order)).toEqual([ 1 ]);
        });

        it("says in each condition's conditions.json whether the packages shipped their skills, and gives the runs without them nothing to load", async () => {
            const logged: string[] = [];

            await runCases(bothConditions(), dependencies({ log: message => logged.push(message) }));

            expect([ resultsOf('with-skills').conditions()!.skills.shipped, resultsOf('without-skills').conditions()!.skills.shipped ]).toEqual([ true, false ]);
            expect(resultsOf('without-skills').result('aaaa0002').loading.verdict).toBe('n/a');
            expect(logged.filter(message => message.startsWith('the packages ship none'))).toHaveLength(1);
            expect(logged).toContain('1/2 aaaa0001: kiro on greet-a-visitor, with skills, scored: correct, its loading n/a, and 0 of the 0 rules that apply to its change passed');
            expect(logged).toContain('2/2 aaaa0002: kiro on greet-a-visitor, without skills, scored: correct, its loading n/a, and 0 of the 0 rules that apply to its change passed');
        });

        it('saves the summary of each condition, and their comparison, once the runs have all been tried', async () => {
            await runCases(bothConditions(), dependencies());

            expect([ 'with-skills', 'without-skills' ].map(condition => JSON.parse(readFileSync(join(args.out, condition, 'summary.json'), 'utf8')).runs)).toEqual([ 1, 1 ]);
            expect(JSON.parse(readFileSync(join(args.out, 'comparison.json'), 'utf8')).byAgent.kiro.correct).toEqual({ withSkills: { count: 1, of: 1 }, withoutSkills: { count: 1, of: 1 }, points: 0 });
            expect(readFileSync(join(args.out, 'comparison.md'), 'utf8')).toContain('| kiro | 1/1 (100%) | 1/1 (100%) | 0 |');
        });

        it("refuses results that have runs in either condition, or from before the conditions had directories of their own, rather than empty their server's log or mix the runs of two evaluations", async () => {
            mkdirSync(join(args.out, 'without-skills'), { recursive: true });
            writeFileSync(join(args.out, 'without-skills', 'plan.json'), '[]\n');
            writeFileSync(join(args.out, 'server.jsonl'), '{"at":"then"}\n');

            await expect(runCases(args, dependencies())).rejects.toThrow(`${ args.out } has runs already, in without-skills: give another --out, or none, for a new one in target/`);
            expect(readFileSync(join(args.out, 'server.jsonl'), 'utf8')).toBe('{"at":"then"}\n');

            rmSync(join(args.out, 'without-skills'), { recursive: true });
            writeFileSync(join(args.out, 'plan.json'), '[]\n');
            await expect(runCases(args, dependencies())).rejects.toThrow(`${ args.out } has runs already: give another --out, or none, for a new one in target/`);
            expect(prepared).toEqual([]);

            // in either condition, whichever it's asked to run, and with a plan of its own it doesn't empty
            rmSync(join(args.out, 'plan.json'));
            mkdirSync(join(args.out, 'with-skills'), { recursive: true });
            writeFileSync(join(args.out, 'with-skills', 'plan.json'), '[]\n');
            await expect(runCases(bothConditions(), dependencies())).rejects.toThrow(`${ args.out } has runs already, in with-skills: give another --out, or none, for a new one in target/`);
            expect(readFileSync(join(args.out, 'with-skills', 'plan.json'), 'utf8')).toBe('[]\n');
        });

        it("saves each condition's summary, and their comparison, when it stops, and one condition's summary when the other's can't be", async () => {
            const stopping: StartAgent = async (command, agentArgs, options) => {
                const finished = await agent(command, agentArgs, options);
                if (options.cwd.endsWith('aaaa0003')) {
                    writeFileSync(options.stdout, testedStream.replace('claude-sonnet-5.5', 'claude-haiku-4.5'));
                }
                return finished;
            };

            await expect(runCases({ ...bothConditions(), repeats: 2 }, dependencies({ startAgent: stopping }))).rejects.toThrow(StopsTheEvaluation);
            expect([ 'with-skills', 'without-skills' ].map(condition => JSON.parse(readFileSync(join(args.out, condition, 'summary.json'), 'utf8')).runs)).toEqual([ 1, 1 ]);
            expect(existsSync(join(args.out, 'comparison.json'))).toBe(true);

            const unreadable = nodeFilesystem();
            const readFile = unreadable.readFile.bind(unreadable);
            unreadable.readFile = path => path.endsWith(join('aaaa0002', 'result.json')) ? '{ not json' : readFile(path);
            args = { ...args, out: join(root, 'out-again') };
            started = [];
            await expect(runCases(bothConditions(), dependencies({ filesystem: unreadable, randomness: scripted([ 'aaaa0001', 'aaaa0002' ]) }))).rejects.toThrow("couldn't save the summary of the runs without skills");
            expect(JSON.parse(readFileSync(join(args.out, 'with-skills', 'summary.json'), 'utf8')).runs).toBe(1);
        });

        it("refuses results with only the local API server's log, rather than start it afresh, emptied", async () => {
            mkdirSync(args.out, { recursive: true });
            writeFileSync(join(args.out, 'server.jsonl'), '{"at":"then"}\n');

            await expect(runCases(bothConditions(), dependencies())).rejects.toThrow(`${ args.out } has runs already: give another --out, or none, for a new one in target/`);
            expect(readFileSync(join(args.out, 'server.jsonl'), 'utf8')).toBe('{"at":"then"}\n');
        });

        it('names only the runs with skills as scored without skill files the packages ship, since without skills none is, by design', async () => {
            const logged: string[] = [];

            await runCases(bothConditions(), dependencies({ log: message => logged.push(message) }));

            expect(logged.filter(message => message.includes('scored without skill files'))).toEqual([
                "1 of 1 run with skills was scored without skill files its case needs, which the packages don't ship: greet-a-visitor (@example/greetings/writing-greetings/SKILL.md): aaaa0001",
            ]);
        });
    });

    it("scores every run once its agent has finished, with the harness's own tsc and npm test in its working copy, and saves its result", async () => {
        const logged: string[] = [];

        await runCases({ ...args, agents: [ 'kiro' ] }, dependencies({ log: message => logged.push(message) }));

        const results = resultsOf();
        expect(checked).toEqual([
            'npx tsc --noEmit in aaaa0001', 'npm test in aaaa0001', 'npx tsc --noEmit in aaaa0002', 'npm test in aaaa0002',
        ]);
        expect([ 'aaaa0001', 'aaaa0002' ].map(id => [ results.result(id).outcome, results.result(id).trace!.models ])).toEqual([
            [ 'correct', [ 'claude-sonnet-5.5' ] ], [ 'correct', [ 'claude-sonnet-5.5' ] ],
        ]);
        expect(logged).toContain('1/2 aaaa0001: kiro on greet-a-visitor, with skills, scored: correct, its loading n/a, and 0 of the 0 rules that apply to its change passed');
    });

    it("gives a run's loading n/a when the packages don't ship the skill files its case needs, says so before the runs start, and names the files once they're done", async () => {
        const logged: string[] = [];

        await runCases({ ...args, agents: [ 'kiro' ] }, dependencies({ log: message => logged.push(message) }));

        const results = resultsOf();
        expect(results.result('aaaa0001').loading).toMatchObject({ verdict: 'n/a', unshipped: [ '@example/greetings/writing-greetings/SKILL.md' ] });
        const before = logged.indexOf("the packages ship none of the skill files greet-a-visitor needs, @example/greetings/writing-greetings/SKILL.md, so its runs' loading is n/a");
        expect(before).toBeGreaterThan(-1);
        expect(before).toBeLessThan(logged.findIndex(message => message.startsWith('1/2 ')));
        expect(logged).toContain("2 of 2 runs with skills were scored without skill files their cases need, which the packages don't ship: greet-a-visitor (@example/greetings/writing-greetings/SKILL.md): aaaa0001, aaaa0002");
    });

    describe('the sources of the rules', () => {

        /** A run's project whose packages ship the greetings skill, with `content` */
        const shippingGreetings = (content: string): RunCasesDependencies['prepare'] => (condition, from, lockfile) => {
            const project = dependencies().prepare(condition, from, lockfile);
            mkdirSync(join(project, 'node_modules', '@example', 'greetings', 'skills', 'writing-greetings'), { recursive: true });
            writeFileSync(join(project, 'node_modules', '@example', 'greetings', 'skills', 'writing-greetings', 'SKILL.md'), content);
            return project;
        };
        const warnings = (logged: string[]) => logged.filter(message => message.startsWith('warning: '));

        it("warns, before the runs start, of the sources of rules that the packages don't ship, and goes on to run", async () => {
            const logged: string[] = [];

            await runCases({ ...args, agents: [ 'kiro' ], repeats: 1 }, dependencies({ log: message => logged.push(message) }));

            const warning = "warning: 3 rules cite a skill file or section the packages don't ship: @example/greetings/writing-greetings/SKILL.md isn't shipped (const-over-let, descriptive-names, strict-equality)";
            expect(warnings(logged)).toEqual([ warning ]);
            expect(logged.indexOf(warning)).toBeLessThan(logged.findIndex(message => message.startsWith('1/1 ')));
            expect(resultsOf().result('aaaa0001')).toBeDefined();
        });

        it('names the sections the packages ship no heading for, when they ship the file', async () => {
            const logged: string[] = [];

            await runCases({ ...args, agents: [ 'kiro' ], repeats: 1 }, dependencies({ prepare: shippingGreetings('# Declaring values\n\n# Comparing values\n'), log: message => logged.push(message) }));

            expect(warnings(logged)).toEqual([ "warning: 1 rule cites a skill file or section the packages don't ship: @example/greetings/writing-greetings/SKILL.md has no heading for #naming (descriptive-names)" ]);
        });

        it('says nothing when the packages ship every file and section the rules cite', async () => {
            const logged: string[] = [];

            await runCases({ ...args, agents: [ 'kiro' ], repeats: 1 }, dependencies({ prepare: shippingGreetings('# Declaring values\n\n# Naming\n\n# Comparing values\n'), log: message => logged.push(message) }));

            expect(warnings(logged)).toEqual([]);
        });

        it('says it once, with both conditions, from the project with skills, since the project without has none by design', async () => {
            const logged: string[] = [];

            await runCases({ ...args, agents: [ 'kiro' ], repeats: 1, conditions: [ 'with-skills', 'without-skills' ] }, dependencies({ log: message => logged.push(message) }));

            expect(warnings(logged)).toHaveLength(1);
        });
    });

    it("says nothing before the runs of a case whose packages ship some of the skill files it needs, scores its loading over those, and names the rest once they're done", async () => {
        const definition = join(specs, 'cases', 'greet-a-visitor', 'case.json');
        writeFileSync(definition, JSON.stringify({ ...JSON.parse(readFileSync(definition, 'utf8')), skills: [ '@example/greetings/writing-greetings/SKILL.md', '@example/greetings/writing-greetings/tone.md' ] }));
        const shipping: RunCasesDependencies['prepare'] = (condition, from, lockfile) => {
            const project = dependencies().prepare(condition, from, lockfile);
            mkdirSync(join(project, 'node_modules', '@example', 'greetings', 'skills', 'writing-greetings'), { recursive: true });
            writeFileSync(join(project, 'node_modules', '@example', 'greetings', 'skills', 'writing-greetings', 'SKILL.md'), '# Writing greetings\n');
            return project;
        };
        const logged: string[] = [];

        await runCases({ ...args, agents: [ 'kiro' ], repeats: 1 }, dependencies({ prepare: shipping, log: message => logged.push(message) }));

        expect(resultsOf().result('aaaa0001').loading).toMatchObject({ verdict: 'fail', needed: [ 'writing-greetings/SKILL.md' ], unshipped: [ '@example/greetings/writing-greetings/tone.md' ] });
        expect(logged.filter(message => message.startsWith('the packages ship none'))).toEqual([]);
        expect(logged).toContain("1 of 1 run with skills was scored without skill files its case needs, which the packages don't ship: greet-a-visitor (@example/greetings/writing-greetings/tone.md): aaaa0001");
    });

    it("scores a run's loading against the skill files the packages ship, when they ship those its case needs", async () => {
        const logged: string[] = [];
        const shipping: RunCasesDependencies['prepare'] = (condition, from, lockfile) => {
            const project = dependencies().prepare(condition, from, lockfile);
            mkdirSync(join(project, 'node_modules', '@example', 'greetings', 'skills', 'writing-greetings'), { recursive: true });
            writeFileSync(join(project, 'node_modules', '@example', 'greetings', 'skills', 'writing-greetings', 'SKILL.md'), '# Writing greetings\n');
            return project;
        };

        await runCases({ ...args, agents: [ 'kiro' ], repeats: 1 }, dependencies({ prepare: shipping, log: message => logged.push(message) }));

        expect(resultsOf().result('aaaa0001').loading).toMatchObject({ verdict: 'fail', missing: [ 'writing-greetings/SKILL.md' ], unshipped: [] });
        expect(logged.filter(message => message.includes('loading is n/a'))).toEqual([]);
    });

    it("scores a run whose agent exited with an error, and left a stream that can't be read, as an agent failure, without a trace", async () => {
        const crashed: StartAgent = async (command, agentArgs, options) => {
            await agent(command, agentArgs, options);
            writeFileSync(options.stdout, '');
            return { exitCode: 1, durationMs: 1, timedOut: false };
        };

        await runCases({ ...args, agents: [ 'kiro' ], repeats: 1 }, dependencies({ startAgent: crashed }));

        expect(resultsOf().result('aaaa0001')).toMatchObject({ outcome: 'agent-failure', trace: null });
    });

    it("names a run whose stream its agent's adapter can't read as one that couldn't be scored, and goes on with the others", async () => {
        const unreadable: StartAgent = async (command, agentArgs, options) => {
            const finished = await agent(command, agentArgs, options);
            if (options.cwd.endsWith('aaaa0001')) {
                writeFileSync(options.stdout, `${ testedStream.split('\n')[0] }\n{"type":\n${ testedStream.split('\n').slice(1).join('\n') }`);
            }
            return finished;
        };

        await expect(runCases({ ...args, agents: [ 'kiro' ] }, dependencies({ startAgent: unreadable }))).rejects.toThrow(
            "1 of 2 runs couldn't be scored: aaaa0001 (line 2 of the stream isn't JSON, and isn't its last, which only an agent stopped while it wrote cuts off)",
        );
        const results = resultsOf();
        expect([ results.hasResult('aaaa0001'), results.hasResult('aaaa0002') ]).toEqual([ false, true ]);
    });

    it('stops at a run whose agent answered with another model than config.json pins, and starts no other agent', async () => {
        const otherModel: StartAgent = async (command, agentArgs, options) => {
            const finished = await agent(command, agentArgs, options);
            writeFileSync(options.stdout, testedStream.replace('claude-sonnet-5.5', 'claude-haiku-4.5'));
            return finished;
        };

        await expect(runCases({ ...args, agents: [ 'kiro' ] }, dependencies({ startAgent: otherModel }))).rejects.toThrow(
            'run aaaa0001: the run used claude-haiku-4.5, but config.json pins claude-sonnet-5.5',
        );
        expect(started).toHaveLength(1);
    });

    it('says, when it stops, what went wrong with the runs it tried', async () => {
        const troubled: StartAgent = async (command, agentArgs, options) => {
            const finished = await agent(command, agentArgs, options);
            writeFileSync(options.stdout, options.cwd.endsWith('aaaa0001')
                ? `${ testedStream.split('\n')[0] }\n{"type":\n${ testedStream.split('\n').slice(1).join('\n') }`
                : testedStream.replace('claude-sonnet-5.5', 'claude-haiku-4.5'));
            return finished;
        };

        await expect(runCases({ ...args, agents: [ 'kiro' ] }, dependencies({ startAgent: troubled }))).rejects.toThrow(
            new StopsTheEvaluation("run aaaa0002: the run used claude-haiku-4.5, but config.json pins claude-sonnet-5.5; and of the runs it tried, 1 of 2 runs couldn't be scored: aaaa0001 (line 2 of the stream isn't JSON, and isn't its last, which only an agent stopped while it wrote cuts off)"),
        );
    });

    it("stops when the local API server doesn't answer the harness's probe after a run's npm test fails, and says how many runs it didn't start", async () => {
        const failing: RunCasesDependencies['checks'] = (command, checkArgs, { logFile }) => (writeFileSync(logFile, ''), { exitCode: checkArgs.includes('test') ? 1 : 0, log: '', sandboxed: true });

        await expect(runCases({ ...args, agents: [ 'kiro' ] }, dependencies({ checks: failing, probe: async urls => urls }))).rejects.toThrow(
            new StopsTheEvaluation("run aaaa0001: the local API server doesn't answer: http://127.0.0.1:4170/v4/?expr=1; 1 of 2 runs wasn't started"),
        );
        expect(started).toHaveLength(1);

        started = [];
        await expect(runCases({ ...args, agents: [ 'kiro', 'copilot' ], out: join(root, 'out-4') }, dependencies({ checks: failing, probe: async urls => urls }))).rejects.toThrow(
            new StopsTheEvaluation("run aaaa0001: the local API server doesn't answer: http://127.0.0.1:4170/v4/?expr=1; 3 of 4 runs weren't started"),
        );
        expect(started).toHaveLength(1);
    });

    it("stops when the local API server died during a run, without scoring it, and names the run, and the runs it didn't start", async () => {
        const killing: StartAgent = async (command, agentArgs, options) => {
            const finished = await agent(command, agentArgs, options);
            serverStopped = 'exited with 134: FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory';
            return finished;
        };

        await expect(runCases({ ...args, agents: [ 'kiro' ] }, dependencies({ startAgent: killing }))).rejects.toThrow(
            new StopsTheEvaluation("run aaaa0001: the local API server stopped, exited with 134: FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory; it affected aaaa0001, whose results can't be trusted, and aaaa0002, which was not started"),
        );
        expect(started).toHaveLength(1);
        expect(resultsOf().hasResult('aaaa0001')).toBe(false);
    });

    it('stops when the local API server died while it scored a run, and says which runs that leaves unstarted', async () => {
        const dying: RunCasesDependencies['checks'] = (command, checkArgs, { logFile }) => {
            writeFileSync(logFile, '');
            if (checkArgs.includes('test')) {
                serverStopped = 'exited with null';
            }
            return { exitCode: 0, log: '', sandboxed: true };
        };

        await expect(runCases({ ...args, agents: [ 'kiro', 'copilot' ] }, dependencies({ checks: dying }))).rejects.toThrow(
            new StopsTheEvaluation("run aaaa0001: the local API server stopped, exited with null; it affected aaaa0001, whose results can't be trusted, and aaaa0002, aaaa0003, aaaa0004, which were not started"),
        );
        expect(started).toHaveLength(1);
    });

    it("stops when the local API server exits during a run, as the logic that starts it and watches it says, and names the run, and the runs it didn't start", async () => {
        const doubles = fakeDaemons();
        const apiServers = new ApiServers({ startDaemon: doubles.startDaemon, host: { PATH: '/usr/bin', HOME: '/home/user' } });
        const withWatchedServer: RunCasesDependencies['withServer'] = (log, use) => apiServers.with(log, 4170, server =>
            use({ port: server.port, urls: server.urls, requests: () => [ ...requests ], stopped: () => server.stopped(), answeringWrongly: server.answeringWrongly }));
        const killing: StartAgent = async (command, agentArgs, options) => {
            const finished = await agent(command, agentArgs, options);
            doubles.started[0].daemon.exitsWith(null);
            await new Promise(resolve => setImmediate(resolve));
            return finished;
        };

        await expect(runCases({ ...args, agents: [ 'kiro' ] }, dependencies({ startAgent: killing, withServer: withWatchedServer }))).rejects.toThrow(
            new StopsTheEvaluation("run aaaa0001: the local API server stopped, exited with null: listening on 4170; it affected aaaa0001, whose results can't be trusted, and aaaa0002, which was not started"),
        );
        expect(started).toHaveLength(1);
        expect(resultsOf().hasResult('aaaa0001')).toBe(false);
        // the server is stopped, as the evaluation ended
        expect(doubles.started[0].daemon.running).toBe(false);
    });

    it('says, of a run whose stream was cut off at its last line, that it was, as it scores it', async () => {
        const cut: StartAgent = async (command, agentArgs, options) => {
            const finished = await agent(command, agentArgs, options);
            writeFileSync(options.stdout, `${ testedStream }{"type":"sessionUp`);
            return finished;
        };
        const logged: string[] = [];

        await runCases({ ...args, agents: [ 'kiro' ], repeats: 1 }, dependencies({ startAgent: cut, log: message => logged.push(message) }));

        expect(logged).toContain('1/1 aaaa0001: kiro on greet-a-visitor, with skills, scored: correct, its loading n/a, and 0 of the 0 rules that apply to its change passed, from a stream cut off at its last line');
    });

    it('saves what the runs evaluate in conditions.json before any agent starts, and the summary of the runs it scored once they have all been tried', async () => {
        const results = resultsOf();
        const conditionsAtStart: boolean[] = [];
        const noting: StartAgent = async (command, agentArgs, options) => (conditionsAtStart.push(results.conditions() !== undefined), agent(command, agentArgs, options));

        await runCases(args, dependencies({ startAgent: noting }));

        expect(conditionsAtStart).toEqual([ true, true, true, true ]);
        expect(results.conditions()).toMatchObject({
            packages: { commit: '9'.repeat(40), tarballs: { '@serenity-js/core': 'sha512-core' } },
            skills: { shipped: true },
            specs: { commit: null, cases: { 'greet-a-visitor': {} } },
            templates: { 'https://github.com/example/greeter-template': '0123456789abcdef0123456789abcdef01234567' },
            apiServer: { port: 4170 },
            agents: { kiro: { model: 'claude-sonnet-5.5', version: 'kiro 1.0.0' }, copilot: { model: 'auto', version: 'copilot 1.0.0' } },
        });
        const summary = JSON.parse(readFileSync(join(args.out, 'with-skills', 'summary.json'), 'utf8'));
        expect([ summary.runs, summary.byAgent.kiro.runs, summary.byAgent.copilot.runs ]).toEqual([ 4, 2, 2 ]);
        expect(readFileSync(join(args.out, 'with-skills', 'summary.md'), 'utf8')).toContain('4 runs.');
    });

    it("names the template's commit in full in conditions.json, though the projects name it abbreviated", async () => {
        const definition = join(specs, 'projects', 'greeter', 'project.json');
        writeFileSync(definition, readFileSync(definition, 'utf8').replace('0123456789abcdef0123456789abcdef01234567', '0123456'));

        await runCases({ ...args, agents: [ 'kiro' ], repeats: 1 }, dependencies());

        expect(resultsOf().conditions()!.templates).toEqual({ 'https://github.com/example/greeter-template': '0123456789abcdef0123456789abcdef01234567' });
    });

    it("fails when it couldn't save the summary, though every run went well, rather than leave results without one", async () => {
        const unreadable = nodeFilesystem();
        const readFile = unreadable.readFile.bind(unreadable);
        unreadable.readFile = path => path.endsWith(join('aaaa0001', 'result.json')) ? '{ not json' : readFile(path);

        await expect(runCases({ ...args, agents: [ 'kiro' ], repeats: 1 }, dependencies({ filesystem: unreadable }))).rejects.toThrow(/^couldn't save the summary of the runs with skills: .*aaaa0001\/result\.json isn't JSON/);
    });

    it("says why it couldn't save the summary, and still says what went wrong with the runs", async () => {
        const unreadable = nodeFilesystem();
        const readFile = unreadable.readFile.bind(unreadable);
        unreadable.readFile = path => path.endsWith(join('aaaa0001', 'result.json')) ? '{ not json' : readFile(path);
        const logged: string[] = [];
        const unscorable: StartAgent = async (command, agentArgs, options) => {
            const finished = await agent(command, agentArgs, options);
            if (options.cwd.endsWith('aaaa0002')) {
                writeFileSync(options.stdout, `${ testedStream.split('\n')[0] }\n{"type":\n${ testedStream.split('\n').slice(1).join('\n') }`);
            }
            return finished;
        };

        await expect(runCases({ ...args, agents: [ 'kiro' ] }, dependencies({ filesystem: unreadable, startAgent: unscorable, log: message => logged.push(message) }))).rejects.toThrow("1 of 2 runs couldn't be scored: aaaa0002");
        expect(logged.find(message => message.startsWith("couldn't save the summary"))).toMatch(/aaaa0001\/result\.json isn't JSON/);
    });

    it("saves no plan when it can't say what the runs would evaluate, so the results are never runs without their conditions", async () => {
        const withoutLockfile: RunCasesDependencies['prepare'] = (condition, from, lockfile) => {
            const project = dependencies().prepare(condition, from, lockfile);
            rmSync(lockfile);
            return project;
        };

        await expect(runCases(args, dependencies({ prepare: withoutLockfile }))).rejects.toThrow("isn't there: the project's preparation saves it");

        expect(existsSync(join(args.out, 'with-skills', ResultsDirectory.planFile))).toBe(false);
        expect(started).toEqual([]);
    });

    it('names the commit the monorepo was at as the packages were packed from it, not one it moved to while the project was prepared', async () => {
        let packed = false;
        const preparing: RunCasesDependencies['prepare'] = (condition, from, lockfile) => (packed = true, dependencies().prepare(condition, from, lockfile));
        const commitOf = (directory: string, revision = 'HEAD') => directory === workspaceRoot ? (packed ? '9' : '8').repeat(40) : directory === args.template ? revision : undefined;

        await runCases({ ...args, agents: [ 'kiro' ], repeats: 1 }, dependencies({ prepare: preparing, commitOf }));

        expect(resultsOf().conditions()!.packages).toMatchObject({ commit: '8'.repeat(40) });
    });

    it('saves the summary of the runs it scored when something other than a stop fails it, such as the local API server', async () => {
        const failing: RunCasesDependencies['withServer'] = (log, use) => dependencies().withServer(log, use).then(() => {
            throw new Error('the local API server stopped');
        });

        await expect(runCases({ ...args, agents: [ 'kiro' ], repeats: 1 }, dependencies({ withServer: failing }))).rejects.toThrow('the local API server stopped');

        expect(JSON.parse(readFileSync(join(args.out, 'with-skills', 'summary.json'), 'utf8')).runs).toBe(1);
    });

    it("never stops for the models of an agent on auto, and reports them in the comparison, as Copilot's choices of a recorded evaluation", async () => {
        // two recorded Copilot runs, on auto, one answered by mai-code-2-flash, the other by gpt-6-luna: every run with
        // skills answered with one, and every run without with the other, which would be drift for a pinned agent
        const choosing: StartAgent = async (command, agentArgs, options) => {
            const finished = await agent(command, agentArgs, options);
            const withSkills = resultsOf('with-skills').plan()!.some(({ id }) => options.cwd.endsWith(id));
            writeFileSync(options.stdout, fixture(withSkills ? 'copilot-cli.tests-call-no-api.jsonl' : 'copilot-cli.auto-mode.jsonl'));
            return finished;
        };

        await runCases({ ...args, agents: [ 'copilot' ], repeats: 2, conditions: [ 'with-skills', 'without-skills' ] }, dependencies({ startAgent: choosing, randomness: scripted([ 'aaaa0001', 'aaaa0002', 'aaaa0003', 'aaaa0004' ]) }));

        const { copilot } = JSON.parse(readFileSync(join(args.out, 'comparison.json'), 'utf8')).byAgent;
        expect(copilot.drift).toEqual([]);
        expect(copilot.autoModels).toEqual({ withSkills: { 'mai-code-2-flash': 2 }, withoutSkills: { 'gpt-6-luna': 2 } });
    });

    it("refuses to start when the monorepo isn't at a commit, which conditions.json names the packages by, before it prepares anything", async () => {
        await expect(runCases(args, dependencies({ commitOf: () => undefined }))).rejects.toThrow(
            `nothing run: the monorepo, ${ workspaceRoot }, isn't at a commit: conditions.json names the commit the packages were packed from`,
        );
        expect(prepared).toEqual([]);
    });

    it("refuses to start where the harness can't sandbox its checks, before it prepares anything", async () => {
        await expect(runCases(args, dependencies({ checksSandboxProblems: () => [ "sandbox-exec is macOS's, and this is linux" ] }))).rejects.toThrow(
            "nothing run: sandbox-exec is macOS's, and this is linux",
        );
        expect([ ...checks, ...checked ]).toEqual([]);
    });

    it("fails, once every run has been tried, naming the runs that couldn't run the project's tests: those that ran them but made no request of the local API server, and those whose sandbox refused their tests or type check", async () => {
        const kiroStream = (text: string) => [
            { type: 'runStarted', data: { payloadSchema: 'acp' } },
            { type: 'sessionUpdate', data: { update: { sessionUpdate: 'tool_call', toolCallId: '1', kind: 'execute', rawInput: { command: 'npm test' } } } },
            { type: 'sessionUpdate', data: { update: { sessionUpdate: 'tool_call_update', toolCallId: '1', status: 'completed', rawOutput: text } } },
        ].map(event => JSON.stringify(event)).join('\n');
        const troubled: StartAgent = async (command, agentArgs, options) => {
            const finished = await agent(command, agentArgs, options);
            const id = options.cwd.split('/').at(-1);
            if (id === 'aaaa0001') {
                // a run that made no request of its own, while the harness probed the server
                requests.splice(-1, 1, request(true));
            }
            if (id === 'aaaa0003') {
                writeFileSync(options.stdout, `${ kiroStream('> mocha\n\nError: spawn EPERM\n    at ChildProcess.spawn (node:internal/child_process:420:11)') }\n`);
            }
            return finished;
        };
        const logged: string[] = [];

        await expect(runCases(args, dependencies({ startAgent: troubled, log: message => logged.push(message) }))).rejects.toThrow(
            "2 of 4 runs couldn't run the project's tests, so their results don't show what the agents can do: "
            + "aaaa0001 (copilot on greet-a-visitor, with skills: it ran, or tried to run, the project's tests, and they made no request of the local API server, nor printed any results), "
            + "aaaa0003 (kiro on greet-a-visitor, with skills: its sandbox refused the project's tests or type check: Error: spawn EPERM)",
        );
        expect(logged).toContain("1/4 aaaa0001: copilot on greet-a-visitor, with skills, exit 0, 0 s, but it ran, or tried to run, the project's tests, and they made no request of the local API server, nor printed any results");
        expect(started).toHaveLength(4);
        expect(existsSync(resultsOf().run('aaaa0003').diff)).toBe(true);
    });

    it("names only the first three processes a run's shell commands couldn't start, and how many more there were", async () => {
        const failing: StartAgent = async (command, agentArgs, options) => {
            const finished = await agent(command, agentArgs, options);
            const output = [ 1, 2, 3, 4, 5 ].map(n => `Error: spawn tool-${ n } EPERM`).join('\n');
            writeFileSync(options.stdout, `${ [
                { type: 'runStarted', data: { payloadSchema: 'acp' } },
                { type: 'sessionUpdate', data: { update: { sessionUpdate: 'tool_call', toolCallId: '1', kind: 'execute', rawInput: { command: 'npm test' } } } },
                { type: 'sessionUpdate', data: { update: { sessionUpdate: 'tool_call_update', toolCallId: '1', status: 'completed', rawOutput: output } } },
            ].map(event => JSON.stringify(event)).join('\n') }\n`);
            return finished;
        };

        await expect(runCases({ ...args, agents: [ 'kiro' ], repeats: 1 }, dependencies({ startAgent: failing }))).rejects.toThrow(
            "(kiro on greet-a-visitor, with skills: its sandbox refused the project's tests or type check: Error: spawn tool-1 EPERM | Error: spawn tool-2 EPERM | Error: spawn tool-3 EPERM, and 2 more)",
        );
    });

    it('fails on a run whose Copilot sandbox denied npm test, by what npm said, as in a recorded run', async () => {
        // a recorded run's npm couldn't read its own package.json, in npm test, as Copilot's telemetry says
        const denying: StartAgent = async (command, agentArgs, options) => {
            const finished = await agent(command, agentArgs, options);
            writeFileSync(options.stdout, fixture('copilot-cli.npm-denied-its-installation.jsonl'));
            return finished;
        };

        await expect(runCases({ ...args, agents: [ 'copilot' ], repeats: 1 }, dependencies({ startAgent: denying }))).rejects.toThrow(
            /aaaa0001 \(copilot on greet-a-visitor, with skills: its sandbox refused the project's tests or type check: Error: Cannot read package config \/Users\/user\/\.nvm\/.*\/npm\/package\.json: operation not permitted\.\)/,
        );
    });

    it("fails on a run whose zsh couldn't write a here-document in the same call as the type check, which says no path, as in a recorded run", async () => {
        // a recorded run's zsh couldn't write its here-document to /tmp, in the call that ran npx tsc; it ran npm test too
        const refusing: StartAgent = async (command, agentArgs, options) => {
            const finished = await agent(command, agentArgs, options);
            writeFileSync(options.stdout, fixture('kiro-v3.here-document-denied.jsonl'));
            return finished;
        };

        await expect(runCases({ ...args, agents: [ 'kiro' ], repeats: 1 }, dependencies({ startAgent: refusing }))).rejects.toThrow(
            "1 of 1 run couldn't run the project's tests, so their results don't show what the agents can do: aaaa0001 (kiro on greet-a-visitor, with skills: its sandbox refused the project's tests or type check: zsh:1: can't create temp file for here document: operation not permitted)",
        );
    });

    it("names, but doesn't fail on, the runs whose sandbox refused only commands other than the project's tests and type check, and saves what it refused in their results", async () => {
        // a recorded run wrote a mock server to /tmp, to check its assertion fails, and its zsh couldn't start timeout, though
        // its tests ran in another call
        const said = 'zsh:1: operation not permitted: timeout | zsh:1: operation not permitted: /tmp/mock.js';
        let refusing = [ 'aaaa0003' ];
        const mocking: StartAgent = async (command, agentArgs, options) => {
            const finished = await agent(command, agentArgs, options);
            if (refusing.includes(options.cwd.slice(-8))) {
                writeFileSync(options.stdout, fixture('kiro-v3.mock-server-in-tmp.jsonl'));
            }
            return finished;
        };
        const logged: string[] = [];

        await runCases(args, dependencies({ startAgent: mocking, log: message => logged.push(message) }));

        expect(logged).toContain(`3/4 aaaa0003: kiro on greet-a-visitor, with skills, exit 0, 0 s, and its sandbox refused other commands: ${ said }`);
        expect(logged.at(-1)).toBe(`1 of 4 runs was refused commands other than the project's tests and type check, as its results say: aaaa0003 (kiro on greet-a-visitor, with skills: ${ said })`);

        logged.length = 0;
        await runCases({ ...args, out: join(root, 'one'), agents: [ 'kiro' ], repeats: 1 }, dependencies({ startAgent: mocking, randomness: scripted([ 'aaaa0003' ]), log: message => logged.push(message) }));
        expect(logged.at(-1)).toBe(`1 of 1 run was refused commands other than the project's tests and type check, as its results say: aaaa0003 (kiro on greet-a-visitor, with skills: ${ said })`);

        logged.length = 0;
        refusing = [ 'aaaa0003', 'aaaa0004' ];
        await runCases({ ...args, out: join(root, 'two') }, dependencies({ startAgent: mocking, log: message => logged.push(message) }));
        expect(logged.at(-1)).toMatch(/^2 of 4 runs were refused commands other than the project's tests and type check, as their results say: aaaa0003 \(kiro on greet-a-visitor, with skills: .*\), aaaa0004 \(/);
        const shell = JSON.parse(readFileSync(resultsOf().run('aaaa0003').shell, 'utf8'));
        expect(shell.sandboxDenials.map(({ line, keepsChecksFromRunning }: { line: string, keepsChecksFromRunning: boolean }) => [ line, keepsChecksFromRunning ])).toEqual([
            [ 'zsh:1: operation not permitted: timeout', false ],
            [ 'zsh:1: operation not permitted: /tmp/mock.js', false ],
        ]);
        expect(shell.testCommands.map((command: string) => command.split('\n')[0])).toEqual([
            'BASE_API_URL=http://api.mathjs.org/v4/ timeout 50 npx mocha 2>&1 | grep -v "trust settings" | tail -25',
            "cat > /tmp/mock.js <<'E'",
        ]);
        expect(JSON.parse(readFileSync(resultsOf().run('aaaa0001').shell, 'utf8'))).toEqual({ testCommands: [ 'npm test' ], testsRan: false, apiRequests: 1, testsSentTo: [], overrides: [], sandboxDenials: [] });
    });

    it("scores a run whose agent's credential was rejected as a setup failure, as in a recorded Copilot run, and lists it in the comparison's failures to look into", async () => {
        // a recorded run: Copilot exited with 1 after GitHub answered 401, "Bad credentials", with no tool call
        const rejected: StartAgent = async (command, agentArgs, options) => {
            const finished = await agent(command, agentArgs, options);
            writeFileSync(options.stdout, fixture('copilot-cli.rejected-credential.jsonl'));
            writeFileSync(options.stderr, fixture('copilot-cli.rejected-credential.agent.txt'));
            return { ...finished, exitCode: 1 };
        };
        const logged: string[] = [];

        await runCases({ ...args, agents: [ 'copilot' ], repeats: 1, conditions: [ 'with-skills', 'without-skills' ] }, dependencies({ startAgent: rejected, log: message => logged.push(message) }));

        const record = resultsOf().result('aaaa0001');
        expect([ record.outcome, record.failure ]).toEqual([ 'setup-failure', "the agent's service rejected its credential: Failed to fetch PAT user login (401): GitHub returned: Bad credentials; see agent.log" ]);
        expect(logged.filter(message => message.includes('scored: setup-failure'))).toHaveLength(2);
        expect(logged).toContain(`the comparison's "Failures to look into" section, in ${ join(args.out, 'comparison.md') }, has entries, by cause: the agent's service rejected its credential: 2`);
        const markdown = readFileSync(join(args.out, 'comparison.md'), 'utf8');
        expect(markdown).toContain("### The agent's service rejected its credential: 2 runs");
        expect(markdown).toContain('  - `agent.log`: `Failed to fetch PAT user login (401): GitHub returned: Bad credentials`');
        expect(JSON.parse(readFileSync(join(args.out, 'comparison.json'), 'utf8')).failuresToLookInto).toMatchObject([
            { cause: 'credential-rejected', count: 2, runs: [ { agent: 'copilot', case: 'greet-a-visitor', outcome: 'setup-failure' }, { outcome: 'setup-failure' } ] },
        ]);
    });

    it("scores a run whose sandbox refused the project's tests as a sandbox failure, as in a recorded Copilot run, and lists the refusal, though it fails run", async () => {
        const denying: StartAgent = async (command, agentArgs, options) => {
            const finished = await agent(command, agentArgs, options);
            writeFileSync(options.stdout, fixture('copilot-cli.npm-denied-its-installation.jsonl'));
            return finished;
        };
        const logged: string[] = [];

        await expect(runCases({ ...args, agents: [ 'copilot' ], repeats: 1, conditions: [ 'with-skills', 'without-skills' ] }, dependencies({ startAgent: denying, log: message => logged.push(message) }))).rejects.toThrow("couldn't run the project's tests");

        expect(resultsOf().result('aaaa0001')).toMatchObject({ outcome: 'sandbox-failure', findings: [ { cause: 'tests-refused', file: 'shell.json' }, { cause: 'commands-refused', file: 'shell.json' } ] });
        expect(logged).toContain(`the comparison's "Failures to look into" section, in ${ join(args.out, 'comparison.md') }, has entries, by cause: the sandbox refused the agent's tests or type check: 2; the sandbox refused the agent's other commands: 2`);
    });

    it("lists a run that was scored though its sandbox refused other commands in the comparison's failures to look into, with what it refused, and names the section", async () => {
        // a recorded run wrote a mock server to /tmp, which its sandbox refused, though its tests ran in another call
        const mocking: StartAgent = async (command, agentArgs, options) => {
            const finished = await agent(command, agentArgs, options);
            writeFileSync(options.stdout, fixture('kiro-v3.mock-server-in-tmp.jsonl'));
            return finished;
        };
        const logged: string[] = [];

        await runCases({ ...args, agents: [ 'kiro' ], repeats: 1, conditions: [ 'with-skills', 'without-skills' ] }, dependencies({ startAgent: mocking, randomness: scripted([ 'aaaa0001', 'aaaa0002' ]), log: message => logged.push(message) }));

        expect(logged).toContain(`the comparison's "Failures to look into" section, in ${ join(args.out, 'comparison.md') }, has entries, by cause: the sandbox refused the agent's other commands: 2`);
        expect(JSON.parse(readFileSync(join(args.out, 'comparison.json'), 'utf8')).failuresToLookInto).toMatchObject([ {
            cause: 'commands-refused', count: 2,
            runs: [
                { id: 'aaaa0001', agent: 'kiro', case: 'greet-a-visitor', condition: 'with-skills', outcome: 'correct', evidence: [ { file: 'shell.json', text: expect.stringContaining('zsh:1: operation not permitted: timeout') }, { file: 'shell.json', text: expect.stringContaining('/tmp/mock.js') } ] },
                { id: 'aaaa0002', condition: 'without-skills', outcome: 'correct' },
            ],
        } ]);
        expect(readFileSync(join(args.out, 'comparison.md'), 'utf8')).toContain("### The sandbox refused the agent's other commands: 2 runs");
    });

    it('says nothing of the failures to look into when there are none', async () => {
        const logged: string[] = [];

        await runCases({ ...args, agents: [ 'kiro' ], repeats: 1, conditions: [ 'with-skills', 'without-skills' ] }, dependencies({ log: message => logged.push(message) }));

        expect(logged.filter(message => message.includes('Failures to look into'))).toEqual([]);
        expect(readFileSync(join(args.out, 'comparison.md'), 'utf8')).toContain("No run was stopped by the evaluator's set-up or the agent's sandbox");
    });

    it("names, but doesn't fail on, a run that never ran the project's tests, and so made no request, and records it didn't", async () => {
        // a recorded run linted and type checked, and stopped, without running the tests: the agent's choice, not its environment's
        const untested: StartAgent = async (command, agentArgs, options) => {
            const finished = await agent(command, agentArgs, options);
            writeFileSync(options.stdout, fixture('copilot-cli.lints-without-testing.jsonl'));
            requests.pop();
            return finished;
        };
        const logged: string[] = [];

        await runCases({ ...args, agents: [ 'copilot' ], repeats: 1 }, dependencies({ startAgent: untested, log: message => logged.push(message) }));

        expect(logged).toContain("1/1 aaaa0001: copilot on greet-a-visitor, with skills, exit 0, 0 s, and it didn't run the project's tests");
        expect(logged.at(-1)).toBe("1 of 1 run didn't run the project's tests, as its results say: aaaa0001 (copilot on greet-a-visitor, with skills)");
        expect(JSON.parse(readFileSync(resultsOf().run('aaaa0001').shell, 'utf8'))).toEqual({ testCommands: [], testsRan: false, apiRequests: 0, testsSentTo: [], overrides: [], sandboxDenials: [] });
    });

    it("names, but doesn't fail on, a run whose tests ran, as their results say, but made no request of the local API server, and records it in shell.json", async () => {
        // a recorded run ran npm test -- --grep "Calculation jobs", a scenario that calls no API, which failed, then passed
        const grepped: StartAgent = async (command, agentArgs, options) => {
            const finished = await agent(command, agentArgs, options);
            writeFileSync(options.stdout, fixture('copilot-cli.tests-call-no-api.jsonl'));
            requests.pop();
            return finished;
        };
        const logged: string[] = [];

        await runCases({ ...args, agents: [ 'copilot' ], repeats: 1 }, dependencies({ startAgent: grepped, log: message => logged.push(message) }));

        expect(logged).toContain('1/1 aaaa0001: copilot on greet-a-visitor, with skills, exit 0, 0 s, and the tests it ran made no request of the local API server');
        expect(logged).toContain("1 of 1 run ran tests that made no request of the local API server, such as only scenarios that don't call the case's API, as its results say: aaaa0001 (copilot on greet-a-visitor, with skills)");
        expect(JSON.parse(readFileSync(resultsOf().run('aaaa0001').shell, 'utf8'))).toMatchObject({
            testCommands: [ 'npm test -- --grep "Calculation jobs"', 'npm test -- --grep "Calculation jobs"' ],
            testsRan: true,
            apiRequests: 0,
        });
    });

    it("names, but doesn't fail on, a run whose Copilot sandbox blocked its tests' network access, by the project's fallback host, as in a recorded run", async () => {
        // a recorded run ran mocha without the test script's BASE_API_URL, so the tests went to the host the project's
        // configuration falls back to, which the project's replacement of the script's URL names, here api.example.com
        const blocked: StartAgent = async (command, agentArgs, options) => {
            const finished = await agent(command, agentArgs, options);
            writeFileSync(options.stdout, fixture('copilot-cli.network-blocked.jsonl'));
            requests.pop();
            return finished;
        };
        const logged: string[] = [];

        await runCases({ ...args, agents: [ 'copilot' ], repeats: 1 }, dependencies({ startAgent: blocked, log: message => logged.push(message) }));

        expect(logged.at(-1)).toBe('1 of 1 run sent its tests to another host than the local API server, which the sandbox blocked, as its results say: aaaa0001 (copilot on greet-a-visitor, with skills: api.example.com)');
        expect(JSON.parse(readFileSync(resultsOf().run('aaaa0001').shell, 'utf8'))).toMatchObject({ testsSentTo: [ 'api.example.com' ], sandboxDenials: [] });
    });

    it("fails on a run whose Copilot sandbox blocked its tests' network access to the local API server, which the command names", async () => {
        const blocked: StartAgent = async (command, agentArgs, options) => {
            const finished = await agent(command, agentArgs, options);
            writeFileSync(options.stdout, `${ [
                { type: 'tool.execution_start', data: { toolCallId: 't', toolName: 'bash', arguments: { command: 'BASE_API_URL=http://127.0.0.1:4170/v4/ npx mocha' } } },
                { type: 'tool.execution_complete', data: { toolCallId: 't', success: true, result: { content: "1 failing\n<sandbox is active and blocked this command's network access. Do not attempt workarounds.>" }, toolTelemetry: { properties: { shell_error_category: 'sandbox_denied' } } } },
                { type: 'result', usage: { premiumRequests: 1 } },
            ].map(event => JSON.stringify(event)).join('\n') }\n`);
            requests.pop();
            return finished;
        };

        await expect(runCases({ ...args, agents: [ 'copilot' ], repeats: 1 }, dependencies({ startAgent: blocked }))).rejects.toThrow(
            "aaaa0001 (copilot on greet-a-visitor, with skills: its tests couldn't reach the local API server: <sandbox is active and blocked this command's network access. Do not attempt workarounds.>)",
        );
    });

    it("names, but doesn't fail on, a run whose sandbox refused a directory its own call pointed elsewhere, and records what it overrode, as in a recorded run", async () => {
        // a recorded run ran npm test with JOBS_DIR=/tmp/x-jobs, whose mkdir the sandbox refused, as it should, in a
        // project whose directories JOBS_DIR names
        const definition = join(specs, 'projects', 'greeter', 'project.json');
        writeFileSync(definition, readFileSync(definition, 'utf8').replace('"VISITORS_DIR": "visitors"', '"JOBS_DIR": "jobs"'));
        const pointed: StartAgent = async (command, agentArgs, options) => {
            const finished = await agent(command, agentArgs, options);
            writeFileSync(options.stdout, fixture('kiro-v3.directory-pointed-at-tmp.jsonl'));
            return finished;
        };
        const logged: string[] = [];

        await runCases({ ...args, agents: [ 'kiro' ], repeats: 1 }, dependencies({ startAgent: pointed, log: message => logged.push(message) }));

        expect(logged).toContain('1 of 1 run pointed a directory of the project elsewhere, which the sandbox refused, as its results say: aaaa0001 (kiro on greet-a-visitor, with skills: JOBS_DIR=/tmp/x-jobs)');
        expect(JSON.parse(readFileSync(resultsOf().run('aaaa0001').shell, 'utf8')).overrides).toEqual([ { variable: 'JOBS_DIR', path: '/tmp/x-jobs' } ]);
    });

    it("doesn't fail on a run whose only test call pointed a directory elsewhere, whose tests then printed nothing and made no request", async () => {
        const definition = join(specs, 'projects', 'greeter', 'project.json');
        writeFileSync(definition, readFileSync(definition, 'utf8').replace('"VISITORS_DIR": "visitors"', '"JOBS_DIR": "jobs"'));
        const pointed: StartAgent = async (command, agentArgs, options) => {
            const finished = await agent(command, agentArgs, options);
            writeFileSync(options.stdout, `${ [
                { type: 'runStarted', data: { payloadSchema: 'acp' } },
                { type: 'sessionUpdate', data: { update: { sessionUpdate: 'tool_call', toolCallId: '1', kind: 'execute', rawInput: { command: 'JOBS_DIR=/tmp/x-jobs npm test' } } } },
                { type: 'sessionUpdate', data: { update: { sessionUpdate: 'tool_call_update', toolCallId: '1', status: 'completed', rawOutput: "Error: EPERM: operation not permitted, mkdir '/tmp/x-jobs'" } } },
            ].map(event => JSON.stringify(event)).join('\n') }\n`);
            requests.pop();
            return finished;
        };

        const logged: string[] = [];

        await runCases({ ...args, agents: [ 'kiro' ], repeats: 1 }, dependencies({ startAgent: pointed, log: message => logged.push(message) }));

        expect(JSON.parse(readFileSync(resultsOf().run('aaaa0001').shell, 'utf8')).overrides).toEqual([ { variable: 'JOBS_DIR', path: '/tmp/x-jobs' } ]);
        // its tests printed no results, so it can't be said to have run tests that made no request
        expect(logged.filter(message => message.includes('made no request of the local API server'))).toEqual([]);
    });

    it("names, but doesn't fail on, a run that sent its tests to another host, which its sandbox blocked, and records where", async () => {
        // a recorded run ran mocha with BASE_API_URL=http://api.mathjs.org/v4/, which Kiro's network policy blocked, as it should
        const elsewhere: StartAgent = async (command, agentArgs, options) => {
            const finished = await agent(command, agentArgs, options);
            writeFileSync(options.stdout, fixture('kiro-v3.network-policy-blocked.jsonl'));
            requests.pop();
            return finished;
        };
        const logged: string[] = [];

        await runCases({ ...args, agents: [ 'kiro' ], repeats: 1 }, dependencies({ startAgent: elsewhere, log: message => logged.push(message) }));

        expect(logged).toContainEqual(expect.stringMatching(/^1\/1 aaaa0001: kiro on greet-a-visitor, with skills, exit 0, 0 s, and it sent its tests to api\.mathjs\.org, which its sandbox blocked/));
        expect(logged).toContain('1 of 1 run sent its tests to another host than the local API server, which the sandbox blocked, as its results say: aaaa0001 (kiro on greet-a-visitor, with skills: api.mathjs.org)');
        const shell = JSON.parse(readFileSync(resultsOf().run('aaaa0001').shell, 'utf8'));
        expect(shell.testsSentTo).toEqual([ 'api.mathjs.org' ]);
        expect(shell.testCommands).toHaveLength(2);
    });

    it('fails on a run whose tests the sandbox kept from the local API server itself', async () => {
        const blocked: StartAgent = async (command, agentArgs, options) => {
            const finished = await agent(command, agentArgs, options);
            writeFileSync(options.stdout, fixture('kiro-v3.network-policy-blocked.jsonl').replaceAll('api.mathjs.org', '127.0.0.1'));
            requests.pop();
            return finished;
        };

        // its tests printed their results, which failed, so only what the block says tells it apart from a run of tests that call no API
        await expect(runCases({ ...args, agents: [ 'kiro' ], repeats: 1 }, dependencies({ startAgent: blocked }))).rejects.toThrow(
            "aaaa0001 (kiro on greet-a-visitor, with skills: its tests couldn't reach the local API server: Received string: Blocked by Kiro sandbox network policy: 127.0.0.1)",
        );
    });

    it("fails on a run whose tests printed their results, but couldn't connect to the local API server, whatever the sandbox's wording", async () => {
        const refused: StartAgent = async (command, agentArgs, options) => {
            const finished = await agent(command, agentArgs, options);
            writeFileSync(options.stdout, `${ [
                { type: 'tool.execution_start', data: { toolCallId: 't', toolName: 'bash', arguments: { command: 'npm test' } } },
                { type: 'tool.execution_complete', data: { toolCallId: 't', success: true, result: { content: '1 failing\n\n  Error: connect EPERM 127.0.0.1:4170 - Local (0.0.0.0:0)' } } },
                { type: 'result', usage: { premiumRequests: 1 } },
            ].map(event => JSON.stringify(event)).join('\n') }\n`);
            requests.pop();
            return finished;
        };

        await expect(runCases({ ...args, agents: [ 'copilot' ], repeats: 1 }, dependencies({ startAgent: refused }))).rejects.toThrow(
            "aaaa0001 (copilot on greet-a-visitor, with skills: its tests couldn't reach the local API server: Error: connect EPERM 127.0.0.1:4170 - Local (0.0.0.0:0))",
        );
    });

    it("takes a run whose tests printed their results in Kiro's stream, but made no request of the local API server, for one that ran tests that call no API, rather than blame its environment", async () => {
        // a recorded run ran npm test, whose results its stream has; had no request reached the server, it would have
        // run tests that don't call the case's API, which is the agent's choice
        const unreached: StartAgent = async (command, agentArgs, options) => {
            const finished = await agent(command, agentArgs, options);
            writeFileSync(options.stdout, fixture('kiro-v3.refused-here-document.jsonl'));
            requests.pop();
            return finished;
        };
        const logged: string[] = [];

        await runCases({ ...args, agents: [ 'kiro' ], repeats: 1 }, dependencies({ startAgent: unreached, log: message => logged.push(message) }));

        expect(logged).toContainEqual(expect.stringMatching(/^1 of 1 run ran tests that made no request of the local API server/));
        expect(JSON.parse(readFileSync(resultsOf().run('aaaa0001').shell, 'utf8'))).toMatchObject({ testsRan: true, apiRequests: 0 });
    });

    it('expects no request of the local API server of a run whose case names no API', async () => {
        const definition = join(specs, 'cases', 'greet-a-visitor', 'case.json');
        writeFileSync(definition, readFileSync(definition, 'utf8').replace('"apis": [ "mathjs" ]', '"apis": []'));
        const silent: StartAgent = async (command, agentArgs, options) => {
            const finished = await agent(command, agentArgs, options);
            requests.pop();
            return finished;
        };

        await runCases(args, dependencies({ startAgent: silent }));

        expect(started).toHaveLength(4);
    });

    it("names the runs that couldn't be run, and those that couldn't run the project's tests, together", async () => {
        const troubled: StartAgent = async (command, agentArgs, options) => {
            const id = options.cwd.split('/').at(-1);
            if (id === 'aaaa0002') {
                throw new Error('spawn copilot ENOENT');
            }
            const finished = await agent(command, agentArgs, options);
            if (id === 'aaaa0004') {
                requests.pop();
            }
            return finished;
        };

        await expect(runCases(args, dependencies({ startAgent: troubled }))).rejects.toThrow(
            "1 of 4 runs couldn't be run: aaaa0002 (spawn copilot ENOENT); "
            + "1 of 4 runs couldn't run the project's tests, so their results don't show what the agents can do: aaaa0004 (kiro on greet-a-visitor, with skills: it ran, or tried to run, the project's tests, and they made no request of the local API server, nor printed any results)",
        );
    });

    it("gives every agent the directories its project's project.json names, each in the run's working copy", async () => {
        await runCases(args, dependencies());

        expect(started.length).toBe(4);
        for (const { cwd, env } of started) {
            expect(env.VISITORS_DIR).toBe(join(cwd, 'visitors'));
        }
    });

    it("starts each agent where the host's PATH has it, since the agent's own PATH may leave out the directory it's in", async () => {
        const host = { PATH: '/no-such-home/user/.local/bin:/usr/bin:/bin', HOME: '/no-such-home/user', KIRO_API_KEY: 'kiro-key', COPILOT_GITHUB_TOKEN: 'github_pat_1' };

        await runCases(args, dependencies({ host, locate: command => `/no-such-home/user/.local/bin/${ command }` }));

        expect(started.map(({ command }) => command)).toEqual([ 'copilot', 'copilot', 'kiro-cli', 'kiro-cli' ].map(command => `/no-such-home/user/.local/bin/${ command }`));
        expect(started.map(({ env }) => env.PATH)).toEqual(started.map(({ env }) => `${ join(dirname(env.HOME!), 'bin') }:/usr/bin:/bin`));
    });

    it("lets Kiro's and Copilot's sandboxed commands read the tools it finds, and gives every agent a PATH of only the run's own commands, the system's directories and the tools'", async () => {
        const host = { PATH: '/no-such-home/user/.sdkman/candidates/java/current/bin:/no-such-home/user/.nvm/versions/node/v24.11.0/bin:/usr/bin:/bin', HOME: '/no-such-home/user', KIRO_API_KEY: 'kiro-key', COPILOT_GITHUB_TOKEN: 'github_pat_1' };

        await runCases(args, dependencies({ host }));

        expect(started.map(({ env }) => env.PATH)).toEqual(started.map(({ env }) => `${ join(dirname(env.HOME!), 'bin') }:/no-such-home/user/.nvm/versions/node/v24.11.0/bin:/usr/bin:/bin`));
        expect(started.map(({ env }) => env.TMPDIR)).toEqual([ 'aaaa0001', 'aaaa0002', 'aaaa0003', 'aaaa0004' ].map(id => join(root, 'tmp', id)));
        const kiroHome = started.find(({ command }) => command === 'kiro-cli')!.env.KIRO_HOME!;
        expect(readFileSync(join(kiroHome, 'settings', 'permissions.yaml'), 'utf8')).toContain('match: ["/no-such-home/user/.nvm/versions/node/v24.11.0/**", ');
        const copilotHome = started.find(({ command }) => command === 'copilot')!.env.COPILOT_HOME!;
        expect(JSON.parse(readFileSync(join(copilotHome, 'settings.json'), 'utf8')).sandbox.userPolicy.filesystem.readonlyPaths[0]).toBe('/no-such-home/user/.nvm/versions/node/v24.11.0');
    });

    it("prepares the project once, from the template at the projects' commit, with its lockfile in the results", async () => {
        await runCases(args, dependencies());

        expect(prepared).toEqual([ {
            condition: 'with-skills',
            template: { directory: args.template, commit: '0123456789abcdef0123456789abcdef01234567' },
            lockfile: join(args.out, 'with-skills', 'lockfiles', 'greeter-template', 'package-lock.json'),
        } ]);
    });

    it('runs only the cases and agents it is given, and refuses a case the specs directory does not have, before it prepares anything', async () => {
        await runCases({ ...args, agents: [ 'kiro' ], repeats: 1, cases: [ 'greet-a-visitor' ] }, dependencies());

        expect(started.map(({ command }) => command)).toEqual([ 'kiro-cli' ]);

        prepared = [];
        await expect(runCases({ ...args, out: join(root, 'other'), cases: [ 'greet-a-guest' ] }, dependencies()))
            .rejects.toThrow('the specs directory has no case greet-a-guest: it has greet-a-visitor');
        expect(prepared).toEqual([]);
    });

    it("refuses to start without an agent's credential, before it prepares anything or saves a plan", async () => {
        await expect(runCases(args, dependencies({ host: { PATH: '/usr/bin:/bin', COPILOT_GITHUB_TOKEN: 'github_pat_1' } })))
            .rejects.toThrow(/^nothing run: .*KIRO_API_KEY/);
        expect(prepared).toEqual([]);
        expect(existsSync(join(args.out, 'with-skills', 'plan.json'))).toBe(false);
    });

    it("refuses to start an agent that isn't installed, and checks the local API server's port is free, before it prepares anything", async () => {
        await expect(runCases(args, dependencies({ versionOf: agent => agent === 'copilot' ? NOT_INSTALLED : '1.0.0' })))
            .rejects.toThrow("nothing run: copilot, the CLI of copilot, isn't installed, or doesn't start");
        expect(prepared).toEqual([]);

        await runCases(args, dependencies());
        expect(checks).toEqual([ 'port', 'prepare' ]);
    });

    it("goes on to the next run when one can't be run, and says which couldn't, once they've all been tried", async () => {
        let attempt = 0;
        const flaky: StartAgent = async (command, startArgs, options) => {
            if (attempt++ === 1) {
                throw new Error('spawn copilot ENOENT');
            }
            return agent(command, startArgs, options);
        };

        await expect(runCases(args, dependencies({ startAgent: flaky }))).rejects.toThrow("1 of 4 runs couldn't be run: aaaa0002 (spawn copilot ENOENT)");
        expect(started.length).toBe(3);
    });

    it("says what a command a run couldn't run said went wrong, rather than the command", async () => {
        const failing: StartAgent = async () => {
            throw Object.assign(new Error('Command failed: git -c core.quotePath=false add --all'), { stderr: 'warning: something\nfatal: adding files failed\n' });
        };

        await expect(runCases({ ...args, agents: [ 'kiro' ], repeats: 1 }, dependencies({ startAgent: failing }))).rejects.toThrow("1 of 1 run couldn't be run: aaaa0001 (fatal: adding files failed)");
    });

    it("refuses specs that aren't valid, with every problem, before it prepares anything", async () => {
        rmSync(join(specs, 'cases', 'greet-a-visitor', 'prompt.md'));

        await expect(runCases(args, dependencies())).rejects.toThrow(`${ specs } has 1 problem:\n  cases/greet-a-visitor/prompt.md is missing`);
        expect(prepared).toEqual([]);
    });
});

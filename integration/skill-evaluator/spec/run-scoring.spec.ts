import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { WrongAnswer } from '../server/wrong-answers.ts';
import type { PerformedRun } from '../src/agent-runs.ts';
import type { ServerRequest } from '../src/api-server.ts';
import { CaseProjects, type CheckCommand } from '../src/case-references.ts';
import { run } from '../src/child-processes.ts';
import { nodeFilesystem } from '../src/filesystem.ts';
import { harnessSkillDirectories } from '../src/harness-skills.ts';
import { ResultsDirectory } from '../src/results/results-directory.ts';
import type { PlannedRun } from '../src/results/schemas.ts';
import { Change, gitDirectoryDiff, type TouchedFile } from '../src/rules.ts';
import { RunScoring, type RunScoringDependencies, StopsTheEvaluation } from '../src/run-scoring.ts';
import { SandboxDenial } from '../src/sandbox-denials.ts';
import { type Case, Specs } from '../src/specs.ts';
import { type WorkingCopy, WorkingCopyPaths } from '../src/working-copy-paths.ts';

const FIXTURE = join(import.meta.dirname, 'fixtures', 'specs');
const specs = Specs.read(FIXTURE, gitDirectoryDiff(run));
const found = specs.cases.get('greet-a-visitor')!;
const project = specs.projects.get('greeter')!;
const urls = { mathjs: 'http://127.0.0.1:4170/v4/', frankfurter: 'http://127.0.0.1:4170/v1' };
const planned: PlannedRun = { id: 'aaaa0001', agent: 'kiro', case: 'greet-a-visitor', repeat: 1, order: 1 };

/** A Kiro stream, as its adapter reads it: the model it answered with, its tool calls, each completed, and its reply */
const kiroStream = ({ model = 'claude-sonnet-5.5', calls = [ { kind: 'execute', rawInput: { command: 'npm test' } } ], reply = 'Done.' }: {
    model?: string, calls?: Array<{ kind: string, rawInput: Record<string, unknown>, status?: string }>, reply?: string,
} = {}) => `${ [
    { type: 'runStarted', data: { payloadSchema: 'acp' } },
    { type: 'sessionUpdate', data: { update: { sessionUpdate: 'config_option_update', configOptions: [ { id: 'model', currentValue: model } ] } } },
    ...calls.map((call, index) => ({ type: 'sessionUpdate', data: { update: { sessionUpdate: 'tool_call', toolCallId: `t${ index }`, status: 'completed', ...call } } })),
    { type: 'sessionUpdate', data: { update: { sessionUpdate: 'agent_message_chunk', content: { text: reply } } } },
    { type: 'sessionUpdate', data: { update: { sessionUpdate: '_meta', _meta: { kiro: { kind: 'session_usage', credits: [ { usage: 0.42 } ] } } } } },
].map(event => JSON.stringify(event)).join('\n') }\n`;

const fixtureFile = (name: string) => readFileSync(join(import.meta.dirname, 'fixtures', name), 'utf8');

const readsTheSkill = { kind: 'read', rawInput: { path: '/w/.kiro/skills/writing-greetings/SKILL.md' } };

describe("a run's scoring", () => {

    let root: string;
    let directory: string;
    /** The run's working copy, as the harness made it before the agent ran */
    let workingCopy: WorkingCopy;
    let results: ResultsDirectory;
    let requests: ServerRequest[];
    let ran: Array<{ command: string, args: string[], cwd: string, logFile: string, timeoutMinutes: number, directories: Record<string, string>, visitorsLeft: boolean, answeringWrongly: boolean }>;
    let exitCodes: { tsc: number, test: number, testWrong: number };
    /** What the harness's npm test printed, which its test.log has */
    let testLog: string;
    /** How many requests of the local API server the harness's npm test makes */
    let testRequests: number;
    let unreachable: string[];
    let probed: string[][];
    /** The wrong answers the local API server is set to give, while the harness's npm test runs against them */
    let answeringWrongly: readonly WrongAnswer[] | undefined;
    /** How many of the requests the harness's npm test makes the local API server answers wrongly, when it is set to */
    let wrongRequests: number;

    const request = (probe = false): ServerRequest => ({ at: new Date().toISOString(), method: 'GET', path: '/v4/?expr=2%2B2', probe });

    const checks: CheckCommand = (command, args, { cwd, logFile, timeoutMinutes, directories }) => {
        ran.push({ command, args, cwd, logFile, timeoutMinutes, directories, visitorsLeft: existsSync(join(cwd, 'visitors', 'left-by-the-agent.json')), answeringWrongly: answeringWrongly !== undefined });
        const tsc = args.includes('tsc');
        writeFileSync(logFile, `${ command } ${ args.join(' ') }\n`);
        if (! tsc) {
            requests.push(...Array.from({ length: testRequests }, (_, index) => answeringWrongly && index < wrongRequests ? { ...request(), wrong: true as const } : request()));
        }
        return { exitCode: tsc ? exitCodes.tsc : answeringWrongly ? exitCodes.testWrong : exitCodes.test, log: tsc ? '' : testLog, sandboxed: true };
    };

    /** The local API server, as a run's scoring uses it, which gives the wrong answers it's told to while `use` runs */
    const server = () => ({
        urls, port: 4170, requests: () => [ ...requests ],
        answeringWrongly: async <T>(answers: readonly WrongAnswer[], use: () => T | Promise<T>): Promise<T> => {
            answeringWrongly = answers;
            try {
                return await use();
            }
            finally {
                answeringWrongly = undefined;
            }
        },
    });

    /** A change to src/greeting.ts that declares a constant and compares loosely on the line it added, and declares another constant on a line it didn't */
    const change = Change.of([ {
        path: 'src/greeting.ts',
        content: 'export const greet = (name: string) => name == "" ? "Hello!" : `Hello, ${ name }!`;\nexport const visitors = [];\n',
        addedLines: new Set([ 1 ]),
    } ]);

    const dependencies = (overrides: Partial<RunScoringDependencies> = {}): RunScoringDependencies => ({
        projects: new CaseProjects({ filesystem: nodeFilesystem(), paths: new WorkingCopyPaths(nodeFilesystem()) }),
        filesystem: nodeFilesystem(),
        checks,
        probe: async (probes: string[]) => (probed.push(probes), unreachable),
        results,
        models: { kiro: 'claude-sonnet-5.5', copilot: 'auto' },
        skills: harnessSkillDirectories(),
        rules: [ ...specs.rules.values() ],
        testTimeoutMinutes: 10,
        versionOf: agent => `${ agent } 3.5.0`,
        unshippedOf: () => [],
        ...overrides,
    });

    const performed = (overrides: Partial<PerformedRun> = {}): PerformedRun => ({
        id: planned.id, exitCode: 0, durationMs: 60_000, timedOut: false,
        environment: [ 'HOME', 'KIRO_API_KEY', 'PATH' ], sandboxDenials: [], testCommands: [ 'npm test' ], testsRan: true, apiRequests: 1, localServerUnreachable: undefined, pointedElsewhere: [], overrides: [], testsSentTo: [],
        workingCopy, change, changed: true, credentials: [],
        ...overrides,
    });

    /** Scores a run whose agent left `stream`, having made `agentRequests` requests of the local API server */
    const score = async (stream: string, { run: overrides = {}, agentRequests = 1, with: given = {}, case: scored = found }: { run?: Partial<PerformedRun>, agentRequests?: number, with?: Partial<RunScoringDependencies>, case?: Case } = {}) => {
        writeFileSync(results.run(planned.id).stream, stream);
        return new RunScoring(dependencies(given)).score(planned, scored, project, performed(overrides), server(), agentRequests);
    };

    beforeEach(() => {
        root = mkdtempSync(join(tmpdir(), 'skill-evaluator-run-scoring-'));
        directory = join(root, 'work', 'runs', planned.id);
        mkdirSync(join(directory, 'visitors'), { recursive: true });
        writeFileSync(join(directory, 'visitors', 'left-by-the-agent.json'), '{}\n');
        workingCopy = new WorkingCopyPaths(nodeFilesystem()).of(directory);
        results = new ResultsDirectory(join(root, 'out'), nodeFilesystem());
        mkdirSync(results.run(planned.id).directory, { recursive: true });
        requests = [ request() ];
        ran = [];
        exitCodes = { tsc: 0, test: 0, testWrong: 1 };
        answeringWrongly = undefined;
        wrongRequests = 1;
        testLog = '';
        testRequests = 2;
        unreachable = [];
        probed = [];
    });
    afterEach(() => rmSync(root, { recursive: true, force: true }));

    it('scores a run whose code compiles and passes its tests as correct, and saves its record, which its results read back', async () => {
        const record = await score(kiroStream({ calls: [ readsTheSkill, { kind: 'execute', rawInput: { command: 'npm test' } } ] }));

        expect(record).toEqual({
            id: 'aaaa0001', agent: 'kiro', case: 'greet-a-visitor', repeat: 1,
            outcome: 'correct', failure: null, findings: [], agentExitCode: 0, timedOut: false, durationMs: 60_000,
            tsc: { exitCode: 0 }, test: { exitCode: 0 }, testAttempts: 1, unreachable: [],
            trace: {
                agentVersion: 'kiro 3.5.0', models: [ 'claude-sonnet-5.5' ], modelAnswered: true, modelUnreported: false, autoMode: null,
                completedToolCalls: 2, attemptedToolCalls: 2, shellCommands: [ 'npm test' ], skillReads: [ { file: 'writing-greetings/SKILL.md', via: 'read' } ], streamCutOff: false,
            },
            usage: { credits: 0.42, premiumRequests: null, nanoAiu: null, costUsd: null, tokens: null },
            loading: { verdict: 'pass', why: 'read every skill file the case needs', needed: [ 'writing-greetings/SKILL.md' ], read: [ 'writing-greetings/SKILL.md' ], missing: [], unshipped: [] },
            verdicts: [
                { rule: 'const-over-let', verdict: 'pass', evidence: [ 'src/greeting.ts:1: const greet = (name: string) => name == "" ? "Hello!" : `Hello, ${ name }!`;' ] },
                { rule: 'strict-equality', verdict: 'fail', evidence: [ 'src/greeting.ts:1: name == ""' ] },
            ],
            done: { wrongAnswers: { verdict: 'n/a', why: 'the case has no wrong answers', exitCode: null, answeredWrongly: 0 }, patterns: [] },
            environment: { agent: [ 'HOME', 'KIRO_API_KEY', 'PATH' ], checksSandboxed: true, serverRequests: { agent: 1, checks: 2 }, testsSentTo: [] },
        });
        expect(results.result(planned.id)).toEqual(record);
    });

    it("runs tsc and npm test in the run's working copy, with its project's directories emptied first, and the logs in its results", async () => {
        await score(kiroStream());

        expect(ran.map(({ command, args, cwd, logFile, timeoutMinutes, directories, visitorsLeft }) => ({ command: `${ command } ${ args.join(' ') }`, cwd, logFile, timeoutMinutes, directories, visitorsLeft }))).toEqual([
            { command: 'npx tsc --noEmit', cwd: directory, logFile: results.run(planned.id).tscLog, timeoutMinutes: 10, directories: { VISITORS_DIR: 'visitors' }, visitorsLeft: false },
            { command: 'npm test', cwd: directory, logFile: results.run(planned.id).testLog, timeoutMinutes: 10, directories: { VISITORS_DIR: 'visitors' }, visitorsLeft: false },
        ]);
        expect(readFileSync(results.run(planned.id).testLog, 'utf8')).toBe('npm test\n');
    });

    it('says no change, and not correct, of a run whose diff changes nothing in the project, though its checks pass', async () => {
        const unchanged = await score(kiroStream(), { run: { changed: false } });

        expect([ unchanged.outcome, unchanged.tsc.exitCode, unchanged.test.exitCode ]).toEqual([ 'no-change', 0, 0 ]);
        expect(results.result(planned.id).outcome).toBe('no-change');
    });

    it("saves the agent's reply", async () => {
        await score(kiroStream({ reply: 'I greeted every visitor.' }));

        expect(results.readRun(planned.id, 'reply')).toBe('I greeted every visitor.\n');
    });

    it('is incorrect when tsc fails, though npm test passes, which it runs all the same, or when npm test fails with the local API server up', async () => {
        exitCodes = { tsc: 2, test: 0, testWrong: 1 };
        const tsc = await score(kiroStream());
        expect([ tsc.outcome, tsc.tsc.exitCode, tsc.test.exitCode ]).toEqual([ 'incorrect', 2, 0 ]);

        exitCodes = { tsc: 0, test: 1, testWrong: 1 };
        const test = await score(kiroStream());
        expect([ test.outcome, test.tsc.exitCode, test.test.exitCode, test.unreachable ]).toEqual([ 'incorrect', 0, 1, [] ]);
        expect(probed).toEqual([ [ 'http://127.0.0.1:4170/v4/?expr=1' ] ]);
    });

    it("stops the evaluation when the local API server doesn't answer the harness's probe after npm test fails, since every later run would fail with it", async () => {
        exitCodes = { tsc: 0, test: 1, testWrong: 1 };
        unreachable = [ 'http://127.0.0.1:4170/v4/?expr=1' ];

        const scored = score(kiroStream());

        await expect(scored).rejects.toThrow(StopsTheEvaluation);
        await expect(scored).rejects.toThrow("run aaaa0001: the local API server doesn't answer: http://127.0.0.1:4170/v4/?expr=1");
        expect(results.hasResult(planned.id)).toBe(false);
    });

    it("is an agent failure when the agent crashed, before it timed out, or attempted no tool call, whatever the checks say, and says so's with no sign of another cause", async () => {
        const exited = await score(kiroStream(), { run: { exitCode: 1 } });
        const idle = await score(kiroStream({ calls: [] }));
        const timedOut = await score(kiroStream(), { run: { exitCode: 143, timedOut: true } });

        expect([ exited.outcome, exited.failure ]).toEqual([ 'agent-failure', "the agent crashed: it exited with 1, with no sign that its credential, the evaluator's set-up or its sandbox stopped it" ]);
        expect([ idle.outcome, idle.failure ]).toEqual([ 'agent-failure', "the agent exited without attempting a tool call, with no sign that its credential, the evaluator's set-up or its sandbox stopped it" ]);
        expect([ timedOut.outcome, timedOut.failure, timedOut.timedOut ]).toEqual([ 'correct', null, true ]);
    });

    it('scores a run whose every tool call failed for other reasons, such as a command that exited with an error, by what it left, rather than as a failure', async () => {
        const failing = kiroStream({ calls: [ { kind: 'execute', status: 'failed', rawInput: { command: 'npm test' } } ] });

        const correct = await score(failing);
        expect([ correct.outcome, correct.failure, correct.trace?.completedToolCalls, correct.trace?.attemptedToolCalls ]).toEqual([ 'correct', null, 0, 1 ]);

        exitCodes = { tsc: 2, test: 1, testWrong: 1 };
        expect((await score(failing)).outcome).toBe('incorrect');
        expect((await score(failing, { run: { changed: false } })).outcome).toBe('no-change');
    });

    describe('when something other than the agent stopped the run', () => {

        const rejected = fixtureFile('copilot-cli.rejected-credential.agent.txt');
        const copilot: PlannedRun = { ...planned, agent: 'copilot' };

        it("is a setup failure when the agent's service rejected its credential, naming the line of agent.log, as in a recorded Copilot run", async () => {
            writeFileSync(results.run(planned.id).agentLog, rejected);
            writeFileSync(results.run(planned.id).stream, fixtureFile('copilot-cli.rejected-credential.jsonl'));

            const record = await new RunScoring(dependencies()).score(copilot, found, project, performed({ exitCode: 1, changed: false }), server(), 0);

            expect(record).toMatchObject({
                outcome: 'setup-failure', trace: null, agentExitCode: 1,
                failure: "the agent's service rejected its credential: Failed to fetch PAT user login (401): GitHub returned: Bad credentials; see agent.log",
                findings: [ { cause: 'credential-rejected', evidence: 'Failed to fetch PAT user login (401): GitHub returned: Bad credentials', file: 'agent.log' } ],
            });
            expect(results.result(planned.id)).toEqual(record);
        });

        it('is an agent failure, not a setup failure, when the agent crashed and its log says nothing of a credential', async () => {
            writeFileSync(results.run(planned.id).agentLog, 'Segmentation fault\n');
            writeFileSync(results.run(planned.id).stream, fixtureFile('copilot-cli.rejected-credential.jsonl'));

            const record = await new RunScoring(dependencies()).score(copilot, found, project, performed({ exitCode: 1 }), server(), 0);

            expect([ record.outcome, record.findings ]).toEqual([ 'agent-failure', [] ]);
        });

        it("is a setup failure when the harness's npm test failed because it couldn't reach the local API server, though the probe answers", async () => {
            exitCodes = { tsc: 0, test: 1, testWrong: 1 };
            testLog = 'Calculation\n  1) adds up\n\nError: connect EPERM 127.0.0.1:4170\n';
            testRequests = 0;

            const record = await score(kiroStream());

            expect(record).toMatchObject({
                outcome: 'setup-failure',
                failure: "npm test couldn't reach the local API server: Error: connect EPERM 127.0.0.1:4170; see test.log",
                findings: [ { cause: 'local-server-unreachable', evidence: 'Error: connect EPERM 127.0.0.1:4170', file: 'test.log' } ],
            });
        });

        it('scores a run as incorrect, not as a setup failure, when its npm test printed a failed connection to the local API server, which answered it, as code the agent wrote could print', async () => {
            exitCodes = { tsc: 0, test: 1, testWrong: 1 };
            testLog = 'Error: connect EPERM 127.0.0.1:4170\n';

            const record = await score(kiroStream());

            expect([ record.outcome, record.findings ]).toEqual([ 'incorrect', [] ]);
        });

        it("is a sandbox failure when the agent attempted tool calls and its sandbox refused the project's tests, whatever the checks say", async () => {
            const refused = SandboxDenial.of('npm test', 'Error: Cannot read package config /Users/user/.nvm/npm/package.json: operation not permitted.');

            const record = await score(kiroStream(), { run: { sandboxDenials: [ refused ] } });

            expect(record).toMatchObject({
                outcome: 'sandbox-failure', agentExitCode: 0,
                failure: "the sandbox refused the agent's tests or type check: Error: Cannot read package config /Users/user/.nvm/npm/package.json: operation not permitted. (in: npm test); see shell.json",
                findings: [ { cause: 'tests-refused', file: 'shell.json' } ],
            });
        });

        it('scores a run whose sandbox refused only other commands as it would any, and lists what it refused in its findings', async () => {
            const refused = SandboxDenial.of("cat > /tmp/mock.js <<'EOF'\nEOF", 'zsh:1: operation not permitted: /tmp/mock.js');

            const record = await score(kiroStream(), { run: { sandboxDenials: [ refused ], testsSentTo: [ 'api.mathjs.org' ] } });

            expect(record.outcome).toBe('correct');
            expect(record.failure).toBeNull();
            expect(record.findings).toEqual([
                { cause: 'commands-refused', evidence: "zsh:1: operation not permitted: /tmp/mock.js (in: cat > /tmp/mock.js <<'EOF')", file: 'shell.json' },
                { cause: 'requests-blocked', evidence: 'api.mathjs.org', file: 'shell.json' },
            ]);
        });

        it("lists the line the agent's own tests printed when they couldn't reach the local API server, though npm test of the harness passed", async () => {
            const record = await score(kiroStream(), { run: { localServerUnreachable: 'Error: connect EPERM 127.0.0.1:4170' } });

            expect(record.outcome).toBe('correct');
            expect(record.findings).toEqual([ { cause: 'local-server-unreachable', evidence: 'Error: connect EPERM 127.0.0.1:4170', file: 'stream.jsonl' } ]);
        });
    });

    it("fails a run's loading when it didn't read a skill file its case needs, and says which", async () => {
        const record = await score(kiroStream());

        expect(record.loading).toEqual({ verdict: 'fail', why: "didn't read writing-greetings/SKILL.md", needed: [ 'writing-greetings/SKILL.md' ], read: [], missing: [ 'writing-greetings/SKILL.md' ], unshipped: [] });
    });

    it('gives every pattern rule of the specs its verdict on what the run changed, as its agent run read it, and none to a rule without patterns', async () => {
        const lets = Change.of([ { path: 'src/counter.ts', content: 'let count = 0;\n', addedLines: new Set([ 1 ]) } ]);

        const record = await score(kiroStream(), { run: { change: lets } });

        expect(record.verdicts).toEqual([
            { rule: 'const-over-let', verdict: 'fail', evidence: [ 'src/counter.ts:1: let count = 0;' ] },
            { rule: 'strict-equality', verdict: 'n/a', evidence: [] },
        ]);
    });

    describe("a case's done checks", () => {

        const answers: WrongAnswer[] = [ { api: 'mathjs', result: '4', answer: '5' } ];
        const patterns = [
            { description: 'nothing says visitor', in: [ 'src' ], expect: 'none', text: 'visitor', ignoreCase: true },
            { description: 'a greeting is made', in: [ 'src' ], expect: 'some', text: 'Hello' },
        ];

        let copy: string;

        beforeEach(() => {
            copy = mkdtempSync(join(tmpdir(), 'skill-evaluator-done-'));
            cpSync(FIXTURE, copy, { recursive: true });
        });
        afterEach(() => rmSync(copy, { recursive: true, force: true }));

        /** The made-up case, with what its case.json says of what makes a run correct made as `edit` says */
        const caseSaying = (edit: (json: Record<string, unknown>) => void): Case => {
            const file = join(copy, 'cases', 'greet-a-visitor', 'case.json');
            const json = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
            delete json.noDoneChecks;
            edit(json);
            writeFileSync(file, JSON.stringify(json));
            return Specs.read(copy, gitDirectoryDiff(run)).cases.get('greet-a-visitor')!;
        };
        const withWrongAnswers = () => caseSaying(json => json.wrongAnswers = answers);
        const withPatterns = () => caseSaying(json => json.done = patterns);

        /** A change that leaves the project with `files`, as src/ and README.md, with the lines it added */
        const leaving = (...files: Array<[ string, string, number[] ]>) => Change.of([], [], files.map(([ path, content, added ]) => ({ path, content, addedLines: new Set(added) })));

        describe('of wrong answers', () => {

            it("runs npm test again once it has passed, with the local API server giving the case's wrong answers, and counts those it gave", async () => {
                const record = await score(kiroStream(), { case: withWrongAnswers() });

                expect(ran.map(({ command, args, answeringWrongly: wrong }) => `${ command } ${ args.join(' ') }${ wrong ? ' (wrong answers)' : '' }`)).toEqual([ 'npx tsc --noEmit', 'npm test', 'npm test (wrong answers)' ]);
                expect(record.done.wrongAnswers).toEqual({ verdict: 'pass', why: 'its tests failed against the wrong answer', exitCode: 1, answeredWrongly: 1 });
                expect(record.outcome).toBe('correct');
                expect(answeringWrongly, 'the server answers rightly again').toBeUndefined();
            });

            it("empties the project's directories before it, as before the first, and keeps its log apart", async () => {
                await score(kiroStream(), { case: withWrongAnswers() });

                expect(ran.map(({ visitorsLeft }) => visitorsLeft)).toEqual([ false, false, false ]);
                expect(ran[2]).toMatchObject({ cwd: directory, logFile: results.run(planned.id).testWrongLog, timeoutMinutes: 10, directories: { VISITORS_DIR: 'visitors' } });
                expect(readFileSync(results.run(planned.id).testLog, 'utf8')).toBe('npm test\n');
            });

            it('is incorrect when its tests pass again, saying they pass when the API gives the wrong answer', async () => {
                exitCodes = { tsc: 0, test: 0, testWrong: 0 };

                const record = await score(kiroStream(), { case: withWrongAnswers() });

                expect(record.outcome).toBe('incorrect');
                expect(record.tsc.exitCode).toBe(0);
                expect(record.test.exitCode).toBe(0);
                expect(record.done.wrongAnswers).toEqual({ verdict: 'fail', why: 'its tests still passed when the server gave the wrong answer 1 time', exitCode: 0, answeredWrongly: 1 });
                expect(results.result(planned.id)).toEqual(record);
            });

            it('says so when its tests passed without ever being given the wrong answer, which they never asked the API for', async () => {
                exitCodes = { tsc: 0, test: 0, testWrong: 0 };
                wrongRequests = 0;

                const record = await score(kiroStream(), { case: withWrongAnswers() });

                expect([ record.outcome, record.done.wrongAnswers.why ]).toEqual([ 'incorrect', 'its tests still passed, though they never asked the API for the wrong answer: the server gave none' ]);
            });

            it("doesn't take a failure for the tests noticing the wrong answer when the server never gave one", async () => {
                wrongRequests = 0;

                const record = await score(kiroStream(), { case: withWrongAnswers() });

                expect(record.done.wrongAnswers).toEqual({ verdict: 'fail', why: "its tests failed, but the server gave no wrong answer, so the failure isn't them noticing one", exitCode: 1, answeredWrongly: 0 });
                expect(record.outcome).toBe('incorrect');
            });

            it.each([
                [ 'tsc fails', { tsc: 2, test: 0, testWrong: 1 }, {}, "its type check failed, so its tests weren't run against the wrong answer" ],
                [ 'npm test fails', { tsc: 0, test: 1, testWrong: 1 }, {}, "its tests failed, so they weren't run against the wrong answer" ],
                [ 'it changed nothing', { tsc: 0, test: 0, testWrong: 1 }, { changed: false }, "it changed nothing, so its tests weren't run against the wrong answer" ],
            ])("doesn't run npm test against the wrong answer when %s", async (_, codes, run, why) => {
                exitCodes = codes;

                const record = await score(kiroStream(), { case: withWrongAnswers(), run });

                expect(ran.some(({ answeringWrongly: wrong }) => wrong)).toBe(false);
                expect(record.done.wrongAnswers).toEqual({ verdict: 'n/a', why, exitCode: null, answeredWrongly: 0 });
            });

            it('leaves a run that could not run as it is, whatever its tests do against the wrong answer', async () => {
                exitCodes = { tsc: 0, test: 0, testWrong: 0 };

                const record = await score(kiroStream({ calls: [] }), { case: withWrongAnswers() });

                expect(record.outcome).toBe('agent-failure');
            });

            it("saves the log of the second npm test without the credentials the agent was given, which the project's code could print", async () => {
                testLog = 'the key is made-up-credential-1\n';

                await score(kiroStream(), { case: withWrongAnswers(), run: { credentials: [ 'made-up-credential-1' ] } });

                expect(readFileSync(results.run(planned.id).testWrongLog, 'utf8')).not.toContain('made-up-credential-1');
            });
        });

        describe('of unchanged paths', () => {

            const unchanged = () => caseSaying(json => json.unchanged = [ 'src/visitors' ]);
            const touching = (...touched: TouchedFile[]) => Change.of([], [], [], touched);

            it('is correct, with a passing verdict, when the run touched no file under them', async () => {
                const record = await score(kiroStream(), { case: unchanged(), run: { change: touching({ path: 'src/greeting.ts', how: 'changed' }) } });

                expect(record.done.patterns).toEqual([ { description: 'src/visitors is left as it started', verdict: 'pass', evidence: [] } ]);
                expect(record.outcome).toBe('correct');
            });

            it.each([
                [ 'changed' ], [ 'added' ], [ 'deleted' ],
            ] as const)('is incorrect when the run %s a file under them, though tsc and npm test pass, and says which', async how => {
                const record = await score(kiroStream(), { case: unchanged(), run: { change: touching({ path: 'src/visitors/list.ts', how }) } });

                expect(record.outcome).toBe('incorrect');
                expect(record.done.patterns).toEqual([ { description: 'src/visitors is left as it started', verdict: 'fail', evidence: [ `${ how } src/visitors/list.ts` ] } ]);
                expect(results.result(planned.id)).toEqual(record);
            });

            it('are checked with the done patterns, which also have to pass', async () => {
                const both = caseSaying(json => {
                    json.done = patterns;
                    json.unchanged = [ 'src/visitors' ];
                });
                const change = Change.of([], [], [ { path: 'src/greeting.ts', content: 'export const greet = () => "Hello!";\n', addedLines: new Set([ 1 ]) } ], [ { path: 'src/visitors/list.ts', how: 'deleted' } ]);

                const record = await score(kiroStream(), { case: both, run: { change } });

                expect([ record.outcome, record.done.patterns.map(({ verdict }) => verdict) ]).toEqual([ 'incorrect', [ 'pass', 'pass', 'fail' ] ]);
            });
        });

        describe('of done patterns', () => {

            const right = leaving([ 'src/greeting.ts', 'export const greet = () => "Hello!";\n', [ 1 ] ]);

            it('gives each its verdict on what the run left, and the run is correct when each passes', async () => {
                const record = await score(kiroStream(), { case: withPatterns(), run: { change: right } });

                expect(record.done.patterns).toEqual([
                    { description: 'nothing says visitor', verdict: 'pass', evidence: [] },
                    { description: 'a greeting is made', verdict: 'pass', evidence: [ 'src/greeting.ts:1: export const greet = () => "Hello!";' ] },
                ]);
                expect(record.outcome).toBe('correct');
            });

            it('is incorrect when any fails, though tsc and npm test pass, and says which and where', async () => {
                const record = await score(kiroStream(), { case: withPatterns(), run: { change: leaving([ 'src/greeting.ts', 'export const greetVisitor = () => "Hello!";\n', [ 1 ] ]) } });

                expect(record.outcome).toBe('incorrect');
                expect(record.done.patterns.map(({ description, verdict }) => `${ description }: ${ verdict }`)).toEqual([ 'nothing says visitor: fail', 'a greeting is made: pass' ]);
                expect(record.done.patterns[0].evidence).toEqual([ 'src/greeting.ts:1: export const greetVisitor = () => "Hello!";' ]);
                expect(results.result(planned.id)).toEqual(record);
            });

            it('is incorrect when it changed nothing a pattern asks for, which no wrong answer would show', async () => {
                const record = await score(kiroStream(), { case: withPatterns(), run: { change: leaving() } });

                expect([ record.outcome, record.done.patterns.map(({ verdict }) => verdict) ]).toEqual([ 'incorrect', [ 'pass', 'fail' ] ]);
            });

            it('does not turn a run that failed its tests into anything but incorrect, nor one that changed nothing into more than no-change', async () => {
                exitCodes = { tsc: 0, test: 1, testWrong: 1 };
                expect((await score(kiroStream(), { case: withPatterns(), run: { change: right } })).outcome).toBe('incorrect');

                exitCodes = { tsc: 0, test: 0, testWrong: 1 };
                expect((await score(kiroStream(), { case: withPatterns(), run: { change: right, changed: false } })).outcome).toBe('no-change');
            });

            it('and wrong answers both have to be satisfied', async () => {
                const both = caseSaying(json => {
                    json.wrongAnswers = answers;
                    json.done = patterns;
                });
                exitCodes = { tsc: 0, test: 0, testWrong: 0 };

                const record = await score(kiroStream(), { case: both, run: { change: right } });

                expect([ record.outcome, record.done.wrongAnswers.verdict, record.done.patterns.map(({ verdict }) => verdict) ]).toEqual([ 'incorrect', 'fail', [ 'pass', 'pass' ] ]);
            });
        });
    });

    it("counts the local API server's requests while the agent ran, as it's given, and those of the harness's checks, but not its probes", async () => {
        exitCodes = { tsc: 0, test: 1, testWrong: 1 };
        const record = await score(kiroStream(), { agentRequests: 3, with: { probe: async () => (requests.push(request(true)), []) } });

        expect(record.environment.serverRequests).toEqual({ agent: 3, checks: 2 });
    });

    it('records the hosts the agent sent its tests to, other than the local API server, which only name the run', async () => {
        const record = await score(kiroStream(), { run: { testsSentTo: [ 'api.mathjs.org' ] } });

        expect([ record.outcome, record.environment.testsSentTo ]).toEqual([ 'correct', [ 'api.mathjs.org' ] ]);
    });

    it("says the checks weren't sandboxed when either of them wasn't", async () => {
        const unsandboxed: CheckCommand = (command, args, options) => ({ ...checks(command, args, options), sandboxed: ! args.includes('test') });

        expect((await score(kiroStream(), { with: { checks: unsandboxed } })).environment.checksSandboxed).toBe(false);
    });

    it("scores a stream whose final line was cut off without it, and says so; one with a line that isn't JSON anywhere else is no run to score", async () => {
        const stream = kiroStream();
        const cut = await score(`${ stream }{"type":"sessionUpdate","data":{"upd`);
        expect(cut.trace!.streamCutOff).toBe(true);

        const lines = stream.trim().split('\n');
        const broken = [ lines[0], '{"type":', ...lines.slice(1) ].join('\n');
        const scored = score(broken);
        await expect(scored).rejects.toThrow("line 2 of the stream isn't JSON");
        await expect(scored).rejects.not.toThrow(StopsTheEvaluation);
    });

    it("is an agent failure, without a trace, when the agent exited with an error, or was stopped, and left a stream that can't be read", async () => {
        const exited = await score('', { run: { exitCode: 1 } });

        expect(exited).toMatchObject({
            outcome: 'agent-failure', agentExitCode: 1, trace: null,
            usage: { credits: null, premiumRequests: null, nanoAiu: null, costUsd: null, tokens: null },
            loading: { verdict: 'n/a', needed: [ 'writing-greetings/SKILL.md' ], read: [], missing: [], unshipped: [] },
            tsc: { exitCode: 0 }, test: { exitCode: 0 },
        });
        expect(exited.failure).toMatch(/^the agent crashed: it exited with 1, and left a stream that couldn't be read: the stream doesn't look like Kiro's/);
        // the run's log by its name, next to result.json, rather than by a path that names whoever ran the evaluation
        expect(exited.failure).toMatch(/; see agent\.log$/);
        expect(exited.failure).not.toContain(root);
        expect(exited.loading.why).toBe("the agent's stream couldn't be read, so it says nothing of the skill files it read");
        expect(results.result(planned.id)).toEqual(exited);

        const stopped = await score('{"type":\n{"type":"runStarted"}\n', { run: { exitCode: 143, timedOut: true } });
        expect([ stopped.outcome, stopped.trace ]).toEqual([ 'agent-failure', null ]);
        expect(stopped.failure).toMatch(/^the timeout stopped the agent, and it left a stream that couldn't be read: line 1 of the stream isn't JSON/);

        const stoppedAtZero = await score('{"type":\n{"type":"runStarted"}\n', { run: { exitCode: 0, timedOut: true } });
        expect([ stoppedAtZero.outcome, stoppedAtZero.trace ]).toEqual([ 'agent-failure', null ]);
    });

    it('is an agent failure, without a trace, when the agent exited with an error and left no stream at all', async () => {
        rmSync(results.run(planned.id).stream, { force: true });

        const record = await new RunScoring(dependencies()).score(planned, found, project, performed({ exitCode: 1 }), server(), 1);

        expect([ record.outcome, record.trace, record.failure ]).toEqual([ 'agent-failure', null, "the agent crashed: it exited with 1, and left a stream that couldn't be read: the agent left no stream; see agent.log" ]);
    });

    it("keeps only the first line of why a stream couldn't be read, as long as a line of a log, whatever the agent wrote in it", async () => {
        const said = `${ 'x'.repeat(1000) }\nsecond line`;
        const stream = `${ JSON.stringify({ type: 'session.start', data: {} }) }\n${ JSON.stringify({ type: 'session.error', data: { message: said } }) }\n${ JSON.stringify({ type: 'result' }) }\n`;
        writeFileSync(results.run(planned.id).stream, stream);

        const record = await new RunScoring(dependencies()).score({ ...planned, agent: 'copilot' }, found, project, performed({ exitCode: 1 }), server(), 1);

        expect(record.failure).toMatch(/^the agent crashed: it exited with 1, and left a stream that couldn't be read: the Copilot session failed: x+…; see agent\.log$/);
        expect(record.failure).not.toContain('second line');
        expect(record.failure!.length).toBeLessThan(400);
    });

    it("redacts the credentials from why a stream couldn't be read, which the agent wrote", async () => {
        const stream = `${ JSON.stringify({ type: 'session.start', data: {} }) }\n${ JSON.stringify({ type: 'session.error', data: { message: 'failed with Bearer made-up-credential-1 and made-up-credential-2' } }) }\n${ JSON.stringify({ type: 'result' }) }\n`;
        writeFileSync(results.run(planned.id).stream, stream);

        const record = await new RunScoring(dependencies()).score({ ...planned, agent: 'copilot' }, found, project, performed({ exitCode: 1, credentials: [ 'made-up-credential-1', 'made-up-credential-2' ] }), server(), 1);

        expect(record.failure).toContain('failed with Bearer [redacted] and [redacted]');
        expect(record.failure).not.toContain('made-up');
    });

    it("redacts the credentials from every file of the run it saves: the checks' logs and the reply, and from the evidence of its failures", async () => {
        const credential = 'made-up-credential-1';
        testLog = `Error: connect EPERM 127.0.0.1:4170 ${ credential }\n`;
        exitCodes.test = 1;
        const record = await score(kiroStream({ reply: `Done, with ${ credential }.` }), { run: { credentials: [ credential ], localServerUnreachable: `connect EPERM 127.0.0.1:4170 ${ credential }` } });

        const files = results.run(planned.id);
        expect(readFileSync(files.reply, 'utf8')).toBe('Done, with [redacted].\n');
        expect(readFileSync(files.testLog, 'utf8')).not.toContain(credential);
        expect(readFileSync(files.result, 'utf8')).not.toContain(credential);
        expect(record.findings.length).toBeGreaterThan(0);
        expect(JSON.stringify(record)).not.toContain(credential);
    });

    it('redacts the credentials from the evidence of the pattern rules, which quotes the lines of the code the agent wrote', async () => {
        const credential = 'made-up-credential-1';
        const leaking = Change.of([ { path: 'src/greeting.ts', content: `export const greet = (name: string) => name == "${ credential }";\n`, addedLines: new Set([ 1 ]) } ]);
        const record = await score(kiroStream(), { run: { change: leaking, credentials: [ credential ] } });

        expect(record.verdicts.flatMap(({ evidence }) => evidence).length).toBeGreaterThan(0);
        expect(readFileSync(results.run(planned.id).result, 'utf8')).not.toContain(credential);
        expect(JSON.stringify(record)).not.toContain(credential);
    });

    it("names the skill files the packages don't ship in the loading of a run without a trace too", async () => {
        const record = await score('', { run: { exitCode: 1 }, with: { unshippedOf: () => [ '@example/greetings/writing-greetings/SKILL.md' ] } });

        expect(record.loading).toMatchObject({ verdict: 'n/a', unshipped: [ '@example/greetings/writing-greetings/SKILL.md' ] });
    });

    it("is a run that couldn't be scored when the agent exited with 0 and left a stream that can't be read, or none", async () => {
        await expect(score('')).rejects.toThrow("the stream doesn't look like Kiro's");
        expect(results.hasResult(planned.id)).toBe(false);

        rmSync(results.run(planned.id).stream);
        await expect(new RunScoring(dependencies()).score(planned, found, project, performed(), server(), 1))
            .rejects.toThrow(`the agent left no stream, in ${ results.run(planned.id).stream }`);
    });

    describe("when the packages don't ship every skill file its case needs, as in two recorded runs, whose packages shipped core's skill but not mocha's", () => {

        // a case that needs two of core's skill files, which the packages shipped, and one of mocha's, which they didn't
        const needing = Specs.read(FIXTURE, gitDirectoryDiff(run)).cases.get('greet-a-visitor')!;
        needing.definition.skills = [
            '@serenity-js/core/serenity-js-screenplay/references/changing-existing-code.md',
            '@serenity-js/core/serenity-js-screenplay/references/questions.md',
            '@serenity-js/mocha/serenity-js-writing-tests/SKILL.md',
        ];
        const unshipped = { unshippedOf: () => [ '@serenity-js/mocha/serenity-js-writing-tests/SKILL.md' ] };
        const recorded = async (agent: PlannedRun['agent'], fixture: string) => {
            writeFileSync(results.run(planned.id).stream, readFileSync(join(import.meta.dirname, 'fixtures', fixture), 'utf8'));
            return new RunScoring(dependencies(unshipped)).score({ ...planned, agent }, needing, project, performed(), server(), 1);
        };

        it('passes a run that read every file of theirs the packages ship, and lists the rest next to the verdict, as a recorded Kiro run did', async () => {
            const record = await recorded('kiro', 'kiro-v3.reads-every-shipped-file.jsonl');

            expect(record.loading).toEqual({
                verdict: 'pass', why: 'read every skill file the case needs that the packages ship',
                needed: [ 'serenity-js-screenplay/references/changing-existing-code.md', 'serenity-js-screenplay/references/questions.md' ],
                read: [ 'serenity-js-screenplay/SKILL.md', 'serenity-js-screenplay/references/changing-existing-code.md', 'serenity-js-screenplay/references/questions.md' ],
                missing: [],
                unshipped: [ '@serenity-js/mocha/serenity-js-writing-tests/SKILL.md' ],
            });
        });

        it("fails a run that didn't read one the packages ship, as a recorded Copilot run didn't read questions.md", async () => {
            const record = await recorded('copilot', 'copilot-cli.misses-a-shipped-file.jsonl');

            expect(record.loading).toEqual({
                verdict: 'fail', why: "didn't read serenity-js-screenplay/references/questions.md",
                needed: [ 'serenity-js-screenplay/references/changing-existing-code.md', 'serenity-js-screenplay/references/questions.md' ],
                read: [ 'serenity-js-screenplay/SKILL.md', 'serenity-js-screenplay/references/changing-existing-code.md' ],
                missing: [ 'serenity-js-screenplay/references/questions.md' ],
                unshipped: [ '@serenity-js/mocha/serenity-js-writing-tests/SKILL.md' ],
            });
        });
    });

    it("gives the loading of a case that needs no skill file n/a, whatever the run read, and records what it read, since reading a skill it didn't need isn't wrong", async () => {
        const needingNone = Specs.read(FIXTURE, gitDirectoryDiff(run)).cases.get('greet-a-visitor')!;
        needingNone.definition.skills = [];
        const scoreNeedingNone = (stream: string) => {
            writeFileSync(results.run(planned.id).stream, stream);
            return new RunScoring(dependencies()).score(planned, needingNone, project, performed(), server(), 1);
        };

        expect((await scoreNeedingNone(kiroStream({ calls: [ readsTheSkill ] }))).loading).toEqual({
            verdict: 'n/a', why: 'the case needs no skill file; the run read 1 skill file', needed: [], read: [ 'writing-greetings/SKILL.md' ], missing: [], unshipped: [],
        });
        const readsTwo = [ readsTheSkill, { kind: 'read', rawInput: { path: '/w/.kiro/skills/writing-greetings/tone.md' } } ];
        expect((await scoreNeedingNone(kiroStream({ calls: readsTwo }))).loading.why).toBe('the case needs no skill file; the run read 2 skill files');
        expect((await scoreNeedingNone(kiroStream())).loading).toEqual({
            verdict: 'n/a', why: 'the case needs no skill file; the run read none', needed: [], read: [], missing: [], unshipped: [],
        });
    });

    it("gives a run's loading n/a when the packages ship none of the skill files its case needs, which it names", async () => {
        const record = await score(kiroStream({ calls: [ readsTheSkill ] }), { with: { unshippedOf: unshippedCase => [ ...unshippedCase.definition.skills ] } });

        expect(record.loading).toEqual({
            verdict: 'n/a', why: 'the packages ship none of the skill files the case needs: @example/greetings/writing-greetings/SKILL.md',
            needed: [], read: [ 'writing-greetings/SKILL.md' ], missing: [], unshipped: [ '@example/greetings/writing-greetings/SKILL.md' ],
        });
    });

    it('stops the evaluation when the stream says another model answered than the one config.json pins, before it runs any check, and flags a stream that names none', async () => {
        await expect(score(kiroStream({ model: 'claude-haiku-4.5' }))).rejects.toThrow(new StopsTheEvaluation('run aaaa0001: the run used claude-haiku-4.5, but config.json pins claude-sonnet-5.5'));
        expect([ ran, results.hasResult(planned.id), existsSync(results.run(planned.id).reply) ]).toEqual([ [], false, false ]);

        const unnamed = kiroStream().split('\n').filter(line => ! line.includes('config_option_update')).join('\n');
        expect((await score(unnamed)).trace!.modelUnreported).toBe(true);
    });

    it("takes the agent's version from its stream, where it has one, as Copilot's has", async () => {
        const copilot: PlannedRun = { ...planned, agent: 'copilot' };
        const stream = `${ [
            { type: 'session.start', data: { copilotVersion: '1.0.114' } },
            { type: 'model.call_start', data: { model: 'claude-sonnet-5.5' } },
            { type: 'tool.execution_start', data: { toolCallId: 't', toolName: 'bash', arguments: { command: 'npm test' } } },
            { type: 'tool.execution_complete', data: { toolCallId: 't', success: true } },
            { type: 'assistant.message', data: { content: 'Done.' } },
            { type: 'result', usage: { premiumRequests: 1 } },
        ].map(event => JSON.stringify(event)).join('\n') }\n`;
        writeFileSync(results.run(planned.id).stream, stream);

        const record = await new RunScoring(dependencies()).score(copilot, found, project, performed(), server(), 1);

        expect([ record.trace!.agentVersion, record.usage.premiumRequests, record.trace!.models ]).toEqual([ '1.0.114', 1, [ 'claude-sonnet-5.5' ] ]);
    });
});

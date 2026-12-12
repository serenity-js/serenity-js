import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { PerformedRun } from '../src/agent-runs.ts';
import type { ServerRequest } from '../src/api-server.ts';
import { CaseProjects, type CheckCommand } from '../src/case-references.ts';
import { run } from '../src/child-processes.ts';
import { nodeFilesystem } from '../src/filesystem.ts';
import { harnessSkillDirectories } from '../src/harness-skills.ts';
import { ResultsDirectory } from '../src/results/results-directory.ts';
import type { PlannedRun } from '../src/results/schemas.ts';
import { Change, gitDirectoryDiff } from '../src/rules.ts';
import { RunScoring, type RunScoringDependencies, StopsTheEvaluation } from '../src/run-scoring.ts';
import { Specs } from '../src/specs.ts';
import { type WorkingCopy, WorkingCopyPaths } from '../src/working-copy-paths.ts';

const FIXTURE = join(import.meta.dirname, 'fixtures', 'specs');
const specs = Specs.read(FIXTURE, gitDirectoryDiff(run));
const found = specs.cases.get('greet-a-visitor')!;
const project = specs.projects.get('greeter')!;
const urls = { mathjs: 'http://127.0.0.1:4170/v4/', frankfurter: 'http://127.0.0.1:4170/v1' };
const planned: PlannedRun = { id: 'aaaa0001', agent: 'kiro', case: 'greet-a-visitor', repeat: 1, order: 1 };

/** A Kiro stream, as its adapter reads it: the model it answered with, its tool calls, each completed, and its reply */
const kiroStream = ({ model = 'claude-sonnet-5.5', calls = [ { kind: 'execute', rawInput: { command: 'npm test' } } ], reply = 'Done.' }: {
    model?: string, calls?: Array<{ kind: string, rawInput: Record<string, unknown> }>, reply?: string,
} = {}) => `${ [
    { type: 'runStarted', data: { payloadSchema: 'acp' } },
    { type: 'sessionUpdate', data: { update: { sessionUpdate: 'config_option_update', configOptions: [ { id: 'model', currentValue: model } ] } } },
    ...calls.map((call, index) => ({ type: 'sessionUpdate', data: { update: { sessionUpdate: 'tool_call', toolCallId: `t${ index }`, status: 'completed', ...call } } })),
    { type: 'sessionUpdate', data: { update: { sessionUpdate: 'agent_message_chunk', content: { text: reply } } } },
    { type: 'sessionUpdate', data: { update: { sessionUpdate: '_meta', _meta: { kiro: { kind: 'session_usage', credits: [ { usage: 0.42 } ] } } } } },
].map(event => JSON.stringify(event)).join('\n') }\n`;

const readsTheSkill = { kind: 'read', rawInput: { path: '/w/.kiro/skills/writing-greetings/SKILL.md' } };

describe("a run's scoring", () => {

    let root: string;
    let directory: string;
    /** The run's working copy, as the harness made it before the agent ran */
    let workingCopy: WorkingCopy;
    let results: ResultsDirectory;
    let requests: ServerRequest[];
    let ran: Array<{ command: string, args: string[], cwd: string, logFile: string, timeoutMinutes: number, directories: Record<string, string>, realDirectory: string | undefined, visitorsLeft: boolean }>;
    let exitCodes: { tsc: number, test: number };
    let unreachable: string[];
    let probed: string[][];

    const request = (probe = false): ServerRequest => ({ at: new Date().toISOString(), method: 'GET', path: '/v4/?expr=2%2B2', probe });

    const checks: CheckCommand = (command, args, { cwd, logFile, timeoutMinutes, directories, realDirectory }) => {
        ran.push({ command, args, cwd, logFile, timeoutMinutes, directories, realDirectory, visitorsLeft: existsSync(join(cwd, 'visitors', 'left-by-the-agent.json')) });
        const tsc = args.includes('tsc');
        writeFileSync(logFile, `${ command } ${ args.join(' ') }\n`);
        if (! tsc) {
            requests.push(request(), request());
        }
        return { exitCode: tsc ? exitCodes.tsc : exitCodes.test, log: '', sandboxed: true };
    };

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
        environment: [ 'HOME', 'KIRO_API_KEY', 'PATH' ], sandboxDenials: [], testCommands: [ 'npm test' ], testsSentTo: [],
        workingCopy, change,
        ...overrides,
    });

    /** Scores a run whose agent left `stream`, having made `agentRequests` requests of the local API server */
    const score = async (stream: string, { run: overrides = {}, agentRequests = 1, with: given = {} }: { run?: Partial<PerformedRun>, agentRequests?: number, with?: Partial<RunScoringDependencies> } = {}) => {
        writeFileSync(results.run(planned.id).stream, stream);
        return new RunScoring(dependencies(given)).score(planned, found, project, performed(overrides), { urls, requests: () => [ ...requests ] }, agentRequests);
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
        exitCodes = { tsc: 0, test: 0 };
        unreachable = [];
        probed = [];
    });
    afterEach(() => rmSync(root, { recursive: true, force: true }));

    it('scores a run whose code compiles and passes its tests as correct, and saves its record, which its results read back', async () => {
        const record = await score(kiroStream({ calls: [ readsTheSkill, { kind: 'execute', rawInput: { command: 'npm test' } } ] }));

        expect(record).toEqual({
            id: 'aaaa0001', agent: 'kiro', case: 'greet-a-visitor', repeat: 1,
            outcome: 'correct', agentFailure: null, agentExitCode: 0, timedOut: false, durationMs: 60_000,
            tsc: { exitCode: 0 }, test: { exitCode: 0 }, testAttempts: 1, unreachable: [],
            trace: {
                agentVersion: 'kiro 3.5.0', models: [ 'claude-sonnet-5.5' ], modelAnswered: true, modelUnreported: false, autoMode: null,
                completedToolCalls: 2, shellCommands: [ 'npm test' ], skillReads: [ { file: 'writing-greetings/SKILL.md', via: 'read' } ], streamCutOff: false,
            },
            usage: { credits: 0.42, premiumRequests: null, nanoAiu: null, costUsd: null, tokens: null },
            loading: { verdict: 'pass', why: 'read every skill file the case needs', needed: [ 'writing-greetings/SKILL.md' ], read: [ 'writing-greetings/SKILL.md' ], missing: [], unshipped: [] },
            verdicts: [
                { rule: 'const-over-let', verdict: 'pass', evidence: [ 'src/greeting.ts:1: const greet = (name: string) => name == "" ? "Hello!" : `Hello, ${ name }!`;' ] },
                { rule: 'strict-equality', verdict: 'fail', evidence: [ 'src/greeting.ts:1: name == ""' ] },
            ],
            environment: { agent: [ 'HOME', 'KIRO_API_KEY', 'PATH' ], checksSandboxed: true, serverRequests: { agent: 1, checks: 2 }, testsSentTo: [] },
        });
        expect(results.result(planned.id)).toEqual(record);
    });

    it("runs tsc and npm test in the run's working copy, with its project's directories emptied first, and the logs in its results", async () => {
        await score(kiroStream());

        // the working copy's real path as it was before the agent ran, for the checks' sandbox to open as it is
        const real = realpathSync(directory);
        expect(ran.map(({ command, args, cwd, logFile, timeoutMinutes, directories, realDirectory, visitorsLeft }) => ({ command: `${ command } ${ args.join(' ') }`, cwd, logFile, timeoutMinutes, directories, realDirectory, visitorsLeft }))).toEqual([
            { command: 'npx tsc --noEmit', cwd: directory, logFile: results.run(planned.id).tscLog, timeoutMinutes: 10, directories: { VISITORS_DIR: 'visitors' }, realDirectory: real, visitorsLeft: false },
            { command: 'npm test', cwd: directory, logFile: results.run(planned.id).testLog, timeoutMinutes: 10, directories: { VISITORS_DIR: 'visitors' }, realDirectory: real, visitorsLeft: false },
        ]);
        expect(readFileSync(results.run(planned.id).testLog, 'utf8')).toBe('npm test\n');
    });

    it('refuses a run whose agent replaced its working copy with a link, rather than empty, or check, what the link leads to', async () => {
        const outside = join(root, 'outside');
        renameSync(directory, outside);
        symlinkSync(outside, directory);

        await expect(score(kiroStream())).rejects.toThrow(`the working copy, ${ directory }, isn't where it was when the run started: it leads to ${ realpathSync(outside) } now`);
        expect([ ran, existsSync(join(outside, 'visitors', 'left-by-the-agent.json')), existsSync(results.run(planned.id).reply) ]).toEqual([ [], true, false ]);
    });

    it("refuses to run npm test in a working copy the type check replaced with a link, as the agent's code could have it do, nor score what it changed after", async () => {
        const outside = join(root, 'outside');
        const moving: CheckCommand = (command, args, options) => {
            const result = checks(command, args, options);
            if (args.includes('tsc')) {
                renameSync(directory, outside);
                symlinkSync(outside, directory);
            }
            return result;
        };

        await expect(score(kiroStream(), { with: { checks: moving } })).rejects.toThrow(`the working copy, ${ directory }, isn't where it was when the run started`);
        expect(ran.map(({ command }) => command)).toEqual([ 'npx' ]);
        expect(results.hasResult(planned.id)).toBe(false);
    });

    it('refuses to score a run whose npm test replaced the working copy with a link, since what its checks said came from what the link leads to', async () => {
        const moving: CheckCommand = (command, args, options) => {
            const result = checks(command, args, options);
            if (args.includes('test')) {
                renameSync(directory, join(root, 'outside'));
                symlinkSync(join(root, 'outside'), directory);
            }
            return result;
        };

        await expect(score(kiroStream(), { with: { checks: moving } })).rejects.toThrow(`the working copy, ${ directory }, isn't where it was when the run started`);
        expect(results.hasResult(planned.id)).toBe(false);
    });

    it("refuses a run whose agent made one of its project's directories a link out of the working copy, rather than empty what it leads to", async () => {
        const outside = join(root, 'outside');
        mkdirSync(outside);
        writeFileSync(join(outside, 'keep.json'), '{}\n');
        rmSync(join(directory, 'visitors'), { recursive: true });
        symlinkSync(outside, join(directory, 'visitors'));

        await expect(score(kiroStream())).rejects.toThrow(/directories\.VISITORS_DIR is visitors, which leads outside the working copy/);
        expect([ ran, existsSync(join(outside, 'keep.json')) ]).toEqual([ [], true ]);
    });

    it("saves the agent's reply", async () => {
        await score(kiroStream({ reply: 'I greeted every visitor.' }));

        expect(results.readRun(planned.id, 'reply')).toBe('I greeted every visitor.\n');
    });

    it('is incorrect when tsc fails, though npm test passes, which it runs all the same, or when npm test fails with the local API server up', async () => {
        exitCodes = { tsc: 2, test: 0 };
        const tsc = await score(kiroStream());
        expect([ tsc.outcome, tsc.tsc.exitCode, tsc.test.exitCode ]).toEqual([ 'incorrect', 2, 0 ]);

        exitCodes = { tsc: 0, test: 1 };
        const test = await score(kiroStream());
        expect([ test.outcome, test.tsc.exitCode, test.test.exitCode, test.unreachable ]).toEqual([ 'incorrect', 0, 1, [] ]);
        expect(probed).toEqual([ [ 'http://127.0.0.1:4170/v4/?expr=1' ] ]);
    });

    it("stops the evaluation when the local API server doesn't answer the harness's probe after npm test fails, since every later run would fail with it", async () => {
        exitCodes = { tsc: 0, test: 1 };
        unreachable = [ 'http://127.0.0.1:4170/v4/?expr=1' ];

        const scored = score(kiroStream());

        await expect(scored).rejects.toThrow(StopsTheEvaluation);
        await expect(scored).rejects.toThrow("run aaaa0001: the local API server doesn't answer: http://127.0.0.1:4170/v4/?expr=1");
        expect(results.hasResult(planned.id)).toBe(false);
    });

    it('is an agent failure when the agent exited with an error, before it timed out, or made no tool calls, whatever the checks say', async () => {
        const exited = await score(kiroStream(), { run: { exitCode: 1 } });
        const idle = await score(kiroStream({ calls: [] }));
        const timedOut = await score(kiroStream(), { run: { exitCode: 143, timedOut: true } });

        expect([ exited.outcome, exited.agentFailure ]).toEqual([ 'agent-failure', 'the agent exited with 1' ]);
        expect([ idle.outcome, idle.agentFailure ]).toEqual([ 'agent-failure', 'the agent made no tool calls' ]);
        expect([ timedOut.outcome, timedOut.agentFailure, timedOut.timedOut ]).toEqual([ 'correct', null, true ]);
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

    it("counts the local API server's requests while the agent ran, as it's given, and those of the harness's checks, but not its probes", async () => {
        exitCodes = { tsc: 0, test: 1 };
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
        expect(exited.agentFailure).toMatch(/^the agent exited with 1, and left a stream that couldn't be read: the stream doesn't look like Kiro's/);
        // the run's log by its name, next to result.json, rather than by a path that names whoever ran the evaluation
        expect(exited.agentFailure).toMatch(/; see agent\.log$/);
        expect(exited.agentFailure).not.toContain(root);
        expect(exited.loading.why).toBe("the agent's stream couldn't be read, so it says nothing of the skill files it read");
        expect(results.result(planned.id)).toEqual(exited);

        const stopped = await score('{"type":\n{"type":"runStarted"}\n', { run: { exitCode: 143, timedOut: true } });
        expect([ stopped.outcome, stopped.trace ]).toEqual([ 'agent-failure', null ]);
        expect(stopped.agentFailure).toMatch(/^the timeout stopped the agent, and it left a stream that couldn't be read: line 1 of the stream isn't JSON/);

        const stoppedAtZero = await score('{"type":\n{"type":"runStarted"}\n', { run: { exitCode: 0, timedOut: true } });
        expect([ stoppedAtZero.outcome, stoppedAtZero.trace ]).toEqual([ 'agent-failure', null ]);
    });

    it('is an agent failure, without a trace, when the agent exited with an error and left no stream at all', async () => {
        rmSync(results.run(planned.id).stream, { force: true });

        const record = await new RunScoring(dependencies()).score(planned, found, project, performed({ exitCode: 1 }), { urls, requests: () => [ ...requests ] }, 1);

        expect([ record.outcome, record.trace, record.agentFailure ]).toEqual([ 'agent-failure', null, "the agent exited with 1, and left a stream that couldn't be read: the agent left no stream; see agent.log" ]);
    });

    it("keeps only the first line of why a stream couldn't be read, as long as a line of a log, whatever the agent wrote in it", async () => {
        const said = `${ 'x'.repeat(1000) }\nsecond line`;
        const stream = `${ JSON.stringify({ type: 'session.start', data: {} }) }\n${ JSON.stringify({ type: 'session.error', data: { message: said } }) }\n${ JSON.stringify({ type: 'result' }) }\n`;
        writeFileSync(results.run(planned.id).stream, stream);

        const record = await new RunScoring(dependencies()).score({ ...planned, agent: 'copilot' }, found, project, performed({ exitCode: 1 }), { urls, requests: () => [ ...requests ] }, 1);

        expect(record.agentFailure).toMatch(/^the agent exited with 1, and left a stream that couldn't be read: the Copilot session failed: x+…; see agent\.log$/);
        expect(record.agentFailure).not.toContain('second line');
        expect(record.agentFailure!.length).toBeLessThan(400);
    });

    it("names the skill files the packages don't ship in the loading of a run without a trace too", async () => {
        const record = await score('', { run: { exitCode: 1 }, with: { unshippedOf: () => [ '@example/greetings/writing-greetings/SKILL.md' ] } });

        expect(record.loading).toMatchObject({ verdict: 'n/a', unshipped: [ '@example/greetings/writing-greetings/SKILL.md' ] });
    });

    it("is a run that couldn't be scored when the agent exited with 0 and left a stream that can't be read, or none", async () => {
        await expect(score('')).rejects.toThrow("the stream doesn't look like Kiro's");
        expect(results.hasResult(planned.id)).toBe(false);

        rmSync(results.run(planned.id).stream);
        await expect(new RunScoring(dependencies()).score(planned, found, project, performed(), { urls, requests: () => [ ...requests ] }, 1))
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
            return new RunScoring(dependencies(unshipped)).score({ ...planned, agent }, needing, project, performed(), { urls, requests: () => [ ...requests ] }, 1);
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
            return new RunScoring(dependencies()).score(planned, needingNone, project, performed(), { urls, requests: () => [ ...requests ] }, 1);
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

        const record = await new RunScoring(dependencies()).score(copilot, found, project, performed(), { urls, requests: () => [ ...requests ] }, 1);

        expect([ record.trace!.agentVersion, record.usage.premiumRequests, record.trace!.models ]).toEqual([ '1.0.114', 1, [ 'claude-sonnet-5.5' ] ]);
    });
});

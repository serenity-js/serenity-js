import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { ResultsDirectory } from '../src/results/results-directory.ts';
import { Conditions, Plan, type PlannedRun, RunRecord } from '../src/results/schemas.ts';
import { Summary } from '../src/results/summary.ts';
import { problemsIn, refused, validated } from '../src/schemas/problems.ts';
import { conditionsOf } from './conditions.ts';
import { MemoryFilesystem } from './memory-filesystem.ts';

const planned: PlannedRun = { id: 'aaaa0001', agent: 'kiro', case: '9-new-interface', repeat: 1, order: 1 };

const record: RunRecord = {
    id: planned.id, agent: planned.agent, case: planned.case, repeat: planned.repeat,
    outcome: 'correct', failure: null, findings: [], agentExitCode: 0, timedOut: false, durationMs: 1,
    tsc: { exitCode: 0 }, test: { exitCode: 0 }, testAttempts: 1, unreachable: [],
    trace: { agentVersion: 'kiro-cli 3.5.0', models: [ 'claude-sonnet-5.5' ], modelAnswered: true, modelUnreported: false, autoMode: null, completedToolCalls: 1, attemptedToolCalls: 1, shellCommands: [], skillReads: [ { file: 'serenity-js-screenplay/SKILL.md', via: 'skill-tool' } ], streamCutOff: false },
    usage: { credits: 0.5, premiumRequests: null, nanoAiu: null, costUsd: null, tokens: null },
    loading: { verdict: 'pass', why: 'read every skill file the case needs', needed: [ 'serenity-js-screenplay/SKILL.md' ], read: [ 'serenity-js-screenplay/SKILL.md' ], missing: [], unshipped: [] },
    verdicts: [ { rule: 'actor-names', verdict: 'pass', evidence: [] } ],
    done: { wrongAnswers: { verdict: 'pass', why: 'its tests failed against the wrong answer', exitCode: 1, answeredWrongly: 1 }, patterns: [ { description: 'nothing says expression', verdict: 'pass', evidence: [] } ] },
    environment: { agent: [ 'KIRO_API_KEY', 'PATH' ], checksSandboxed: true, serverRequests: { agent: 0, checks: 2 }, testsSentTo: [] },
};

const json = (value: unknown) => `${ JSON.stringify(value, null, 2) }\n`;

describe('ResultsDirectory', () => {

    const filesystem = () => new MemoryFilesystem();

    it('reads back the shell commands of a run that ran the tests, and what its sandbox refused, as a run saves them, and refuses a malformed entry by its path', () => {
        const files = filesystem();
        const results = new ResultsDirectory('/out/b', files);
        const denial = { command: 'cat > /tmp/mock.js', line: 'zsh:1: operation not permitted: /tmp/mock.js', keepsChecksFromRunning: false };
        files.writeFile(results.run('aaaa0001').shell, json({ testCommands: [ 'npm test' ], testsRan: true, apiRequests: 0, testsSentTo: [ 'api.mathjs.org' ], overrides: [ { variable: 'JOBS_DIR', path: '/tmp/x-jobs' } ], sandboxDenials: [ denial ] }));

        expect(results.shell('aaaa0001')).toEqual({ testCommands: [ 'npm test' ], testsRan: true, apiRequests: 0, testsSentTo: [ 'api.mathjs.org' ], overrides: [ { variable: 'JOBS_DIR', path: '/tmp/x-jobs' } ], sandboxDenials: [ denial ] });
        expect(results.shell('aaaa0002')).toBeUndefined();

        files.writeFile(results.run('aaaa0001').shell, json({ testCommands: [], testsRan: false, apiRequests: 0, testsSentTo: [], overrides: [], sandboxDenials: [ { ...denial, keepsChecksFromRunning: 'no' } ] }));
        expect(() => results.shell('aaaa0001')).toThrow(/sandboxDenials\[0\]\.keepsChecksFromRunning/);

        files.writeFile(results.run('aaaa0001').shell, json({ testCommands: [], testsRan: false, apiRequests: 0, testsSentTo: [], overrides: [], sandboxDenials: [ 'zsh:1: operation not permitted: /tmp/mock.js' ] }));
        expect(() => results.shell('aaaa0001')).toThrow('sandboxDenials[0] is "zsh:1: operation not permitted: /tmp/mock.js", not an object');

        files.writeFile(results.run('aaaa0001').shell, json({ sandboxDenials: [] }));
        expect(() => results.shell('aaaa0001')).toThrow(/testCommands/);

        files.writeFile(results.run('aaaa0001').shell, json({ testCommands: [], testsRan: false, apiRequests: 0, overrides: [], sandboxDenials: [] }));
        expect(() => results.shell('aaaa0001')).toThrow(/testsSentTo/);

        files.writeFile(results.run('aaaa0001').shell, json({ testCommands: [], testsRan: false, apiRequests: 0, testsSentTo: [], overrides: [ { variable: 'JOBS_DIR' } ], sandboxDenials: [] }));
        expect(() => results.shell('aaaa0001')).toThrow(/overrides\[0\]\.path/);

        files.writeFile(results.run('aaaa0001').shell, json({ testCommands: [], testsRan: 'yes', apiRequests: -1, testsSentTo: [], overrides: [], sandboxDenials: [] }));
        expect(() => results.shell('aaaa0001')).toThrow(/testsRan[\s\S]*apiRequests/);
    });

    it('has no plan or conditions before they are saved', () => {
        const results = new ResultsDirectory('/out/b', filesystem());

        expect(results.plan()).toBeUndefined();
        expect(results.conditions()).toBeUndefined();
        expect(results.hasResult('aaaa0001')).toBe(false);
    });

    it('writes every file as JSON indented by two spaces, with a final newline, and reads it back', () => {
        const files = filesystem();
        const results = new ResultsDirectory('/out/b', files);
        const conditions = conditionsOf({ templateCommit: '1'.repeat(40), port: 4170 });

        results.savePlan([ planned ]);
        results.saveConditions(conditions);
        results.saveResult(record);

        expect(files.files.get('/out/b/plan.json')).toBe(json([ planned ]));
        expect(files.files.get('/out/b/runs/aaaa0001/result.json')).toBe(json(record));
        expect(results.plan()).toEqual([ planned ]);
        expect(results.conditions()).toEqual(conditions);
        expect(results.result('aaaa0001')).toEqual(record);
    });

    it("writes the summary as JSON and as markdown, and knows where a template's lockfile and a run's files go", () => {
        const files = filesystem();
        const results = new ResultsDirectory('/out/b', files);
        const summary = Summary.of([ record ]);

        results.saveSummary(summary);

        expect(files.files.get('/out/b/summary.json')).toBe(json(summary));
        expect(files.files.get('/out/b/summary.md')).toBe(summary.toMarkdown());
        expect(results.lockfile('serenity-js-mocha-template')).toBe('/out/b/lockfiles/serenity-js-mocha-template/package-lock.json');
        expect(results.run('aaaa0001')).toMatchObject({ directory: '/out/b/runs/aaaa0001', diff: '/out/b/runs/aaaa0001/diff.patch', reply: '/out/b/runs/aaaa0001/reply.md', stream: '/out/b/runs/aaaa0001/stream.jsonl' });
    });

    it("refuses a result.json of another run than its directory's", () => {
        const files = filesystem();
        files.writeFile('/out/b/runs/aaaa0001/result.json', JSON.stringify({ ...record, id: 'bbbb0001' }));

        expect(() => new ResultsDirectory('/out/b', files).result('aaaa0001')).toThrow("/out/b/runs/aaaa0001/result.json is run bbbb0001's, not aaaa0001's");
    });

    it("reads a run's diff and reply, and nothing where it has none", () => {
        const files = filesystem();
        files.writeFile('/out/b/runs/aaaa0001/diff.patch', '+ added');

        expect(new ResultsDirectory('/out/b', files).readRun('aaaa0001', 'diff')).toBe('+ added');
        expect(new ResultsDirectory('/out/b', files).readRun('aaaa0001', 'reply')).toBeUndefined();
    });

    it('refuses a file with a field that is wrong, missing, or one it does not take, naming each by its path and the file', () => {
        const files = filesystem();
        const { failure: _, ...withoutFailure } = record;
        files.writeFile('/out/b/runs/aaaa0001/result.json', JSON.stringify({ ...withoutFailure, findings: [ { cause: 'bad-luck', evidence: 'x', file: 'agent.log' } ], outcome: 'fine', trace: { ...record.trace!, models: 'claude' }, verdicts: [ { ...record.verdicts[0], scoredBy: 'me' } ] }));
        files.writeFile('/out/b/plan.json', '{ not json');

        expect(() => new ResultsDirectory('/out/b', files).result('aaaa0001')).toThrow([
            '/out/b/runs/aaaa0001/result.json: outcome is "fine", not one of correct, incorrect, setup-failure, sandbox-failure, agent-failure, no-change',
            '/out/b/runs/aaaa0001/result.json: failure is missing',
            '/out/b/runs/aaaa0001/result.json: findings[0].cause is "bad-luck", not one of credential-rejected, local-server-unreachable, tests-refused, commands-refused, requests-blocked',
            '/out/b/runs/aaaa0001/result.json: trace.models is "claude", not a list',
            "/out/b/runs/aaaa0001/result.json: verdicts[0].scoredBy isn't a field it takes: rule, verdict, evidence",
        ].join('\n'));
        expect(() => new ResultsDirectory('/out/b', files).plan()).toThrow("/out/b/plan.json isn't JSON");
    });

    it("says whether a run's stream was cut off at its end, and where its tests went other than the local API server", () => {
        const { streamCutOff: _, ...trace } = record.trace!;
        const { testsSentTo: __, ...environment } = record.environment;

        expect(problemsIn(RunRecord, { ...record, trace, environment }, 'result.json')).toEqual([
            'result.json: trace.streamCutOff is missing',
            'result.json: environment.testsSentTo is missing',
        ]);
        expect(problemsIn(RunRecord, { ...record, trace: { ...trace, streamCutOff: true }, environment: { ...environment, testsSentTo: [ 'api.mathjs.org' ] } }, 'result.json')).toEqual([]);
    });

    it("names the skill files a run's case needs that the packages don't ship, and keeps no trace of a run whose agent's stream couldn't be read", () => {
        const { unshipped: _, ...loading } = record.loading;

        expect(problemsIn(RunRecord, { ...record, loading }, 'result.json')).toEqual([ 'result.json: loading.unshipped is missing' ]);
        expect(problemsIn(RunRecord, {
            ...record, outcome: 'agent-failure', trace: null,
            loading: { ...record.loading, verdict: 'n/a', unshipped: [ '@serenity-js/mocha/serenity-js-writing-tests/SKILL.md' ] },
        }, 'result.json')).toEqual([]);
    });

    it('refuses a run that gives a rule more than one verdict, and takes one that gives each of its rules one', () => {
        const twice = [ { rule: 'actor-names', verdict: 'pass', evidence: [] }, { rule: 'actor-names', verdict: 'fail', evidence: [] } ];
        const each = [ { rule: 'actor-names', verdict: 'pass', evidence: [] }, { rule: 'strict-equality', verdict: 'fail', evidence: [] }, { rule: 'const-over-let', verdict: 'n/a', evidence: [] } ];

        expect(problemsIn(RunRecord, { ...record, verdicts: each }, 'result.json')).toEqual([]);

        expect(problemsIn(RunRecord, { ...record, verdicts: twice }, 'result.json'))
            .toEqual([ 'result.json: verdicts[1].rule is "actor-names", not a rule no other verdict of the run names' ]);
    });

    it("says what the conditions' fields have to be", () => {
        const conditions = conditionsOf({ templateCommit: 'abc', port: 0 });

        expect(problemsIn(Conditions, { ...conditions, agents: { claude: { model: 'x', version: 'y' } } }, 'conditions.json')).toEqual([
            'conditions.json: templates["https://github.com/serenity-js/serenity-js-mocha-template"] is "abc", not a commit, as 40 hex digits',
            'conditions.json: apiServer.port is 0, not a port, 1 to 65535',
            "conditions.json: agents.claude isn't a field it takes: kiro, copilot",
        ]);
    });
});

describe('problemsIn', () => {

    const schema = z.strictObject({ name: z.string({ error: 'a string' }), runs: z.array(z.strictObject({ id: z.string({ error: 'a string' }) }), { error: 'a list' }) }, { error: 'an object' });
    const source = z.strictObject({
        source: z.discriminatedUnion('kind', [
            z.strictObject({ kind: z.literal('file'), path: z.string({ error: 'a string' }) }, { error: 'an object' }),
            z.strictObject({ kind: z.literal('url'), url: z.string({ error: 'a string' }) }, { error: 'an object' }),
        ], { error: 'one of file, url' }),
    }, { error: 'an object' });

    it('lists every problem, each with its path in the file, and none for a value that passes', () => {
        expect(problemsIn(schema, { runs: [ { id: 1 }, { id: 'b', extra: true } ] }, 'f.json')).toEqual([
            'f.json: name is missing',
            'f.json: runs[0].id is 1, not a string',
            "f.json: runs[1].extra isn't a field it takes: id",
        ]);
        expect(problemsIn(schema, { name: 'n', runs: [] }, 'f.json')).toEqual([]);
    });

    it('says a field is missing whatever it would have had to be, an enum, a nullable value or a union', () => {
        const conditions = conditionsOf({ templateCommit: '1'.repeat(40), port: 4170 });

        expect(problemsIn(Plan, [ { id: 'aaaa0001', case: 'c', repeat: 1, order: 1 } ], 'plan.json')).toEqual([ 'plan.json: [0].agent is missing' ]);
        expect(problemsIn(Conditions, { ...conditions, specs: { cases: {} } }, 'conditions.json')).toEqual([ 'conditions.json: specs.commit is missing' ]);
        expect(problemsIn(source, { source: { path: 'a' } }, 'f.json')).toEqual([ 'f.json: source.kind is missing' ]);
    });

    it("names a key that isn't one, and a key a path can't show with a dot, in brackets", () => {
        const conditions = conditionsOf({ templateCommit: '1'.repeat(40), port: 4170 });
        const hashes = { request: `sha256:${ 'a'.repeat(64) }`, rules: `sha256:${ 'a'.repeat(64) }` };

        expect(problemsIn(Conditions, { ...conditions, specs: { commit: null, cases: { '..': hashes, '': hashes } } }, 'conditions.json')).toEqual([
            `conditions.json: specs.cases has the key "..", which isn't a name, without a slash, and not . or ..`,
            `conditions.json: specs.cases has the key "", which isn't a name, without a slash, and not . or ..`,
        ]);
        expect(problemsIn(Conditions, { ...conditionsOf({ templateCommit: 'abc', port: 4170 }) }, 'conditions.json'))
            .toEqual([ 'conditions.json: templates["https://github.com/serenity-js/serenity-js-mocha-template"] is "abc", not a commit, as 40 hex digits' ]);
    });

    it("names the fields of a union's option, and a discriminator that isn't one", () => {
        expect(problemsIn(source, { source: { kind: 'file', path: 'a', extra: true } }, 'f.json'))
            .toEqual([ "f.json: source.extra isn't a field it takes: kind, path" ]);
        expect(problemsIn(source, { source: { kind: 'git', path: 'a' } }, 'f.json'))
            .toEqual([ 'f.json: source.kind is "git", not one of file, url' ]);
    });

    it("says a refused field isn't allowed, and why, whatever its value, and lets a value without it pass", () => {
        const rule = z.strictObject({ id: z.string({ error: 'a string' }), fix: refused('a rule finds code, and changes none') }, { error: 'an object' });

        expect(problemsIn(rule, { id: 'a', fix: { template: 'x' } }, 'rule.yml')).toEqual([ "rule.yml: fix isn't allowed: a rule finds code, and changes none" ]);
        expect(problemsIn(rule, { id: 'a', fix: null }, 'rule.yml')).toEqual([ "rule.yml: fix isn't allowed: a rule finds code, and changes none" ]);
        expect(problemsIn(rule, { id: 'a' }, 'rule.yml')).toEqual([]);
    });

    it('names the file itself when the value is of the wrong kind, and returns the value when it passes', () => {
        expect(problemsIn(schema, [], 'f.json')).toEqual([ 'f.json: the file is [], not an object' ]);
        expect(validated(schema, { name: 'n', runs: [] }, 'f.json')).toEqual({ name: 'n', runs: [] });
    });
});

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { adapterOf } from '../src/agents/index.ts';
import { credentialRejectedIn, type FailureEvidence, failureOf, findingsOf } from '../src/failures.ts';
import { SandboxDenial } from '../src/sandbox-denials.ts';

const fixture = (name: string) => readFileSync(join(import.meta.dirname, 'fixtures', name), 'utf8');

/** What a run that did its work left: its agent exited with 0, its npm test passed, and its sandbox refused nothing */
const left = (overrides: Partial<FailureEvidence> = {}): FailureEvidence => ({
    exitCode: 0, timedOut: false, agentLog: '', test: { exitCode: 0, log: '', requests: 0 }, port: 4170,
    sandboxDenials: [], pointedElsewhere: [], testsSentTo: [], localServerUnreachable: undefined, credentials: [],
    ...overrides,
});

const npmDenied = 'Error: Cannot read package config /Users/user/.nvm/versions/node/v24.11.0/lib/node_modules/npm/package.json: operation not permitted.';
const refusedTests = SandboxDenial.of('npm test', npmDenied);
const refusedTemporaryFile = SandboxDenial.of("cat > /tmp/mock.js <<'EOF'\nEOF\nnpm test", 'zsh:1: operation not permitted: /tmp/mock.js');

describe('credentialRejectedIn', () => {

    it("names the line of a recorded Copilot run's log that says its credential was rejected", () => {
        expect(credentialRejectedIn(fixture('copilot-cli.rejected-credential.agent.txt'))).toBe('Failed to fetch PAT user login (401): GitHub returned: Bad credentials');
    });

    it('recognises a 401 that says it was unauthorized, as another service words it', () => {
        expect(credentialRejectedIn('request failed\nHTTP 401 Unauthorized: invalid api key\n')).toBe('HTTP 401 Unauthorized: invalid api key');
    });

    it('says nothing of a log that only mentions a number, or credentials in general', () => {
        expect(credentialRejectedIn('')).toBeUndefined();
        expect(credentialRejectedIn('listening on port 4017\nSet the GH_TOKEN environment variable to authenticate\n')).toBeUndefined();
        expect(credentialRejectedIn('took 401 ms\n')).toBeUndefined();
    });
});

describe('findingsOf', () => {

    it('is empty for a run that did its work, and whose sandbox refused nothing', () => {
        expect(findingsOf(left())).toEqual([]);
    });

    it('names a rejected credential, by the line of agent.log that says so, when the agent exited with an error, as in a recorded Copilot run', () => {
        expect(findingsOf(left({ exitCode: 1, agentLog: fixture('copilot-cli.rejected-credential.agent.txt') }))).toEqual([
            { cause: 'credential-rejected', evidence: 'Failed to fetch PAT user login (401): GitHub returned: Bad credentials', file: 'agent.log' },
        ]);
    });

    it('ignores a line about a rejected credential in the log of an agent that exited with 0, or that the timeout stopped, which it recovered from', () => {
        const agentLog = fixture('copilot-cli.rejected-credential.agent.txt');

        expect(findingsOf(left({ exitCode: 0, agentLog }))).toEqual([]);
        expect(findingsOf(left({ exitCode: 143, timedOut: true, agentLog }))).toEqual([]);
    });

    it("names the line of the harness's npm test that says it couldn't reach the local API server, when it failed", () => {
        const log = 'Calculation\n  1) adds up\nError: connect EPERM 127.0.0.1:4170\n';

        expect(findingsOf(left({ test: { exitCode: 1, log, requests: 0 } }))).toEqual([
            { cause: 'local-server-unreachable', evidence: 'Error: connect EPERM 127.0.0.1:4170', file: 'test.log' },
        ]);
        expect(findingsOf(left({ test: { exitCode: 0, log, requests: 0 } }))).toEqual([]);
        expect(findingsOf(left({ test: { exitCode: 1, log: 'Error: connect ECONNREFUSED 127.0.0.1:9999\n', requests: 0 } }))).toEqual([]);
    });

    it("doesn't take a line the harness's npm test printed for a failed connection when the local API server answered it, since the agent's code could have printed it", () => {
        const log = 'Error: connect EPERM 127.0.0.1:4170\n';

        expect(findingsOf(left({ test: { exitCode: 1, log, requests: 2 } }))).toEqual([]);
    });

    it("names the line the agent's own tests printed when they couldn't reach the local API server, from the stream", () => {
        expect(findingsOf(left({ localServerUnreachable: 'Error: connect EPERM 127.0.0.1:4170' }))).toEqual([
            { cause: 'local-server-unreachable', evidence: 'Error: connect EPERM 127.0.0.1:4170', file: 'stream.jsonl' },
        ]);
    });

    it("names what the agent's sandbox refused of the project's tests or type check, and of other commands, each by the line and its command, from shell.json", () => {
        expect(findingsOf(left({ sandboxDenials: [ refusedTests, refusedTemporaryFile ] }))).toEqual([
            { cause: 'tests-refused', evidence: `${ npmDenied } (in: npm test)`, file: 'shell.json' },
            { cause: 'commands-refused', evidence: "zsh:1: operation not permitted: /tmp/mock.js (in: cat > /tmp/mock.js <<'EOF')", file: 'shell.json' },
        ]);
    });

    it("counts a refusal of the tests' paths that the agent's own call pointed elsewhere as a refused command, not as one that stopped the tests", () => {
        expect(findingsOf(left({ sandboxDenials: [ refusedTests ], pointedElsewhere: [ refusedTests ] }))).toEqual([
            { cause: 'commands-refused', evidence: `${ npmDenied } (in: npm test)`, file: 'shell.json' },
        ]);
    });

    it('names each host the sandbox blocked the tests from, from shell.json, which the run sent them to', () => {
        expect(findingsOf(left({ testsSentTo: [ 'api.mathjs.org', 'api.frankfurter.app' ] }))).toEqual([
            { cause: 'requests-blocked', evidence: 'api.mathjs.org', file: 'shell.json' },
            { cause: 'requests-blocked', evidence: 'api.frankfurter.app', file: 'shell.json' },
        ]);
    });

    it('cuts the evidence to about a line of a log, whichever file it comes from, so that a file the agent wrote to cannot swell the results', () => {
        const long = `${ 'x'.repeat(5000) } Bad credentials ${ 'y'.repeat(5000) }`;
        const [ rejected ] = findingsOf(left({ exitCode: 1, agentLog: long }));
        const [ unreachable ] = findingsOf(left({ test: { exitCode: 1, log: `${ 'z'.repeat(5000) } connect EPERM 127.0.0.1:4170`, requests: 0 } }));
        const [ streamed ] = findingsOf(left({ localServerUnreachable: `connect EPERM 127.0.0.1:4170 ${ 'z'.repeat(5000) }` }));

        for (const finding of [ rejected, unreachable, streamed ]) {
            expect(finding.evidence.length).toBeLessThanOrEqual(301);
            expect(finding.evidence.endsWith('…')).toBe(true);
        }
    });

    it('redacts the credentials the evaluator passed from the evidence, as a rejected credential may be quoted with the one that was sent', () => {
        const [ finding ] = findingsOf(left({ exitCode: 1, agentLog: 'Request failed (401): Bad credentials, Authorization: Bearer made-up-credential-1 for ghp_madeup2\tafter  tab\n', credentials: [ 'made-up-credential-1', 'ghp_madeup2' ] }));

        expect(finding.evidence).toBe('Request failed (401): Bad credentials, Authorization: Bearer [redacted] for [redacted] after tab');
    });

    it('redacts a credential before it cuts the evidence, so that it cannot straddle the cut', () => {
        const credential = 'made-up-credential-abcdefghijklmnopqrstuvwxyz';
        const [ finding ] = findingsOf(left({ exitCode: 1, agentLog: `Bad credentials ${ 'x'.repeat(285) } ${ credential }\n`, credentials: [ credential ] }));

        expect(finding.evidence).not.toContain('made-up');
        expect(finding.evidence).not.toContain('abcdef');
    });

    it('redacts a credential from the test command and the refused line a finding names', () => {
        const credential = 'made-up-credential-1';
        const command = `KIRO_API_KEY=${ credential } npm test`;
        const line = `zsh:1: operation not permitted: ${ credential }`;
        const [ finding ] = findingsOf(left({ sandboxDenials: [ SandboxDenial.of(command, line) ], credentials: [ credential ] }));

        expect(finding.evidence).toBe('zsh:1: operation not permitted: [redacted] (in: KIRO_API_KEY=[redacted] npm test)');
    });

    it("redacts a credential from the other evidence a finding names: the tests' output, and the host the tests were sent to", () => {
        const credential = 'made-up-credential-1';
        const evidence = findingsOf(left({
            test: { exitCode: 1, log: `Error: connect EPERM 127.0.0.1:4170 ${ credential }\n`, requests: 0 },
            testsSentTo: [ `${ credential }.example.com` ],
            localServerUnreachable: `connect EPERM 127.0.0.1:4170 ${ credential }`,
            credentials: [ credential ],
        })).map(finding => finding.evidence);

        expect(evidence.length).toBeGreaterThan(0);
        expect(evidence.join()).not.toContain('made-up');
    });

    it('redacts nothing for an empty credential, and leaves evidence without a credential unchanged, though it looks like a token', () => {
        const agentLog = 'Bad credentials: Bearer abc.def-123 ghp_looksliketoken https://user:secret@github.com/x\n';

        expect(findingsOf(left({ exitCode: 1, agentLog, credentials: [ '' ] }))[0].evidence).toBe('Bad credentials: Bearer abc.def-123 ghp_looksliketoken https://user:secret@github.com/x');
        expect(findingsOf(left({ exitCode: 1, agentLog, credentials: [ 'kiro-key-1234' ] }))[0].evidence).toBe('Bad credentials: Bearer abc.def-123 ghp_looksliketoken https://user:secret@github.com/x');
    });

    it('names only the first line of a command, and keeps what it names to a line of a log', () => {
        const long = SandboxDenial.of(`${ 'x'.repeat(500) }\nnpm test`, 'zsh:1: operation not permitted: /tmp/y');
        const [ finding ] = findingsOf(left({ sandboxDenials: [ long ] }));

        expect(finding.evidence.split('\n')).toHaveLength(1);
        expect(finding.evidence.length).toBeLessThan(450);
    });

    it('names the refused command of a recorded Kiro run that wrote a mock server to /tmp, though its tests ran, as a refused command', () => {
        const sandboxDenials = adapterOf('kiro').sandboxDenials(fixture('kiro-v3.mock-server-in-tmp.jsonl'), [ '/work/runs/c967713b' ]);

        expect(findingsOf(left({ sandboxDenials })).map(({ cause, file }) => [ cause, file ])).toEqual([ [ 'commands-refused', 'shell.json' ], [ 'commands-refused', 'shell.json' ] ]);
        expect(findingsOf(left({ sandboxDenials })).map(({ evidence }) => evidence)).toEqual([
            'zsh:1: operation not permitted: timeout (in: BASE_API_URL=http://api.mathjs.org/v4/ timeout 50 npx mocha 2>&1 | grep -v "trust settings" | tail -25)',
            "zsh:1: operation not permitted: /tmp/mock.js (in: cat > /tmp/mock.js <<'E')",
        ]);
    });
});

describe('failureOf', () => {

    const none = { exitCode: 0, timedOut: false, attemptedToolCalls: 5 };

    it('is none for a run that did its work, whether or not its sandbox refused it other commands', () => {
        expect(failureOf({ ...none, findings: [] })).toBeUndefined();
        expect(failureOf({ ...none, findings: findingsOf(left({ sandboxDenials: [ refusedTemporaryFile ], testsSentTo: [ 'api.mathjs.org' ] })) })).toBeUndefined();
    });

    it("is the evaluator's set-up, naming the rejected credential, for a recorded Copilot run that exited with 1 without a tool call", () => {
        const findings = findingsOf(left({ exitCode: 1, agentLog: fixture('copilot-cli.rejected-credential.agent.txt') }));

        expect(failureOf({ exitCode: 1, timedOut: false, attemptedToolCalls: 0, findings })).toEqual({
            outcome: 'setup-failure',
            why: "the agent's service rejected its credential: Failed to fetch PAT user login (401): GitHub returned: Bad credentials; see agent.log",
        });
    });

    it("is the set-up when the harness's npm test could not reach the local API server, whatever the agent did", () => {
        const findings = findingsOf(left({ test: { exitCode: 1, log: 'Error: connect EPERM 127.0.0.1:4170\n', requests: 0 } }));

        expect(failureOf({ ...none, findings })).toEqual({ outcome: 'setup-failure', why: "npm test couldn't reach the local API server: Error: connect EPERM 127.0.0.1:4170; see test.log" });
        expect(failureOf({ ...none, attemptedToolCalls: 0, findings })?.outcome).toBe('setup-failure');
    });

    it("is not the set-up when only the agent's own tests couldn't reach the local API server, which npm test of the harness did", () => {
        expect(failureOf({ ...none, findings: findingsOf(left({ localServerUnreachable: 'Error: connect EPERM 127.0.0.1:4170' })) })).toBeUndefined();
    });

    it("is the sandbox's when the agent attempted tool calls and the sandbox refused its tests or type check, as in a recorded Copilot run", () => {
        const sandboxDenials = adapterOf('copilot').sandboxDenials(fixture('copilot-cli.npm-denied-its-installation.jsonl'), [ '/work/runs/89f7d87e' ]);
        const findings = findingsOf(left({ sandboxDenials }));

        expect(failureOf({ ...none, findings })).toEqual({
            outcome: 'sandbox-failure',
            why: expect.stringMatching(/^the sandbox refused the agent's tests or type check: Error: Cannot read package config .*operation not permitted\. \(in: .*\); see shell\.json$/),
        });
    });

    it("is the sandbox's for a recorded Kiro run whose zsh couldn't write a here-document in the call that ran the type check", () => {
        const sandboxDenials = adapterOf('kiro').sandboxDenials(fixture('kiro-v3.here-document-denied.jsonl'), [ '/work/runs/b0b01c8b' ]);

        expect(failureOf({ ...none, findings: findingsOf(left({ sandboxDenials })) })?.outcome).toBe('sandbox-failure');
    });

    it("is not the sandbox's when it refused only other commands, as in a recorded Kiro run that wrote a mock server to /tmp", () => {
        const sandboxDenials = adapterOf('kiro').sandboxDenials(fixture('kiro-v3.mock-server-in-tmp.jsonl'), [ '/work/runs/c967713b' ]);

        expect(failureOf({ ...none, findings: findingsOf(left({ sandboxDenials })) })).toBeUndefined();
    });

    it("isn't the sandbox's when the agent attempted no tool call, which a refusal of its tests couldn't have kept it from", () => {
        const findings = findingsOf(left({ sandboxDenials: [ refusedTests ] }));

        expect(failureOf({ exitCode: 0, timedOut: false, attemptedToolCalls: 0, findings })?.outcome).toBe('agent-failure');
    });

    it("is the agent's, saying it crashed, when it exited with an error with no sign of another cause", () => {
        expect(failureOf({ exitCode: 1, timedOut: false, attemptedToolCalls: 4, findings: [] })).toEqual({ outcome: 'agent-failure', why: expect.stringContaining('the agent crashed: it exited with 1') });
    });

    it("is the agent's, saying it attempted no tool call, even when it exited with 0 or ran out of time", () => {
        expect(failureOf({ exitCode: 0, timedOut: false, attemptedToolCalls: 0, findings: [] })).toEqual({ outcome: 'agent-failure', why: expect.stringContaining('the agent exited without attempting a tool call') });
        expect(failureOf({ exitCode: 143, timedOut: true, attemptedToolCalls: 0, findings: [] })?.outcome).toBe('agent-failure');
    });

    it('says in an agent failure that nothing in the run points to its credential, the set-up or the sandbox', () => {
        expect(failureOf({ exitCode: 1, timedOut: false, attemptedToolCalls: 0, findings: [] })?.why).toMatch(/with no sign that its credential, the evaluator's set-up or its sandbox stopped it$/);
    });

    it("isn't a failure when every tool call the agent attempted failed for another reason, such as a command that exited with an error", () => {
        expect(failureOf({ ...none, attemptedToolCalls: 3, findings: [] })).toBeUndefined();
    });

    it("is the agent's, with the stream's problem, when it crashed and left a stream that couldn't be read, and the log says nothing of another cause", () => {
        expect(failureOf({ exitCode: 1, timedOut: false, attemptedToolCalls: undefined, unreadable: "the agent crashed: it exited with 1, and left a stream that couldn't be read: no stream; see agent.log", findings: [] }))
            .toEqual({ outcome: 'agent-failure', why: "the agent crashed: it exited with 1, and left a stream that couldn't be read: no stream; see agent.log" });
    });

    it('puts the credential before the sandbox and the agent, which a rejected credential explains', () => {
        const findings = findingsOf(left({ exitCode: 1, agentLog: fixture('copilot-cli.rejected-credential.agent.txt'), sandboxDenials: [ refusedTests ] }));

        expect(failureOf({ exitCode: 1, timedOut: false, attemptedToolCalls: 2, findings })?.outcome).toBe('setup-failure');
    });
});

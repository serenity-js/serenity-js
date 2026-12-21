// Why a run couldn't run, or what its environment did to one that did, decided only from what the run's files say: the
// agent's log, the harness's npm test log, the stream, and what the agent's sandbox refused or blocked, which shell.json
// saves. A finding names the line, or the command or host, that says it, and the file it came from, so that the
// comparison can list them for analysis, by cause: whether the sandbox or the set-up needs to change. A failure is the
// finding that stopped the run, if there is one, and says whose problem it was.
import { agentFailureOf, exitedWithError, type Failure } from './outcome.ts';
import { localServerUnreachableIn, type SandboxDenial } from './sandbox-denials.ts';

/** What can be wrong around a run, which isn't the agent's doing, in the order the comparison lists them */
export const CAUSES = [ 'credential-rejected', 'local-server-unreachable', 'tests-refused', 'commands-refused', 'requests-blocked' ] as const;
export type Cause = typeof CAUSES[number];

/** What each cause says of the run, as the comparison names it */
export const CAUSES_SAID: Readonly<Record<Cause, string>> = {
    'credential-rejected': "the agent's service rejected its credential",
    'local-server-unreachable': "tests couldn't reach the local API server",
    'tests-refused': "the sandbox refused the agent's tests or type check",
    'commands-refused': "the sandbox refused the agent's other commands",
    'requests-blocked': "the sandbox blocked the tests' requests to hosts other than the local API server",
};

/** The files of a run's directory that a finding can come from */
export const FINDING_FILES = [ 'agent.log', 'test.log', 'stream.jsonl', 'shell.json' ] as const;
export type FindingFile = typeof FINDING_FILES[number];

/** One thing a run's files say went wrong around it: the cause, what says so, and the file of the run's directory it's in */
export interface Finding {
    readonly cause: Cause;
    readonly evidence: string;
    readonly file: FindingFile;
}

/** How long the command a finding names can be: its first line, and about as much of it as a line of a log */
const MAX_COMMAND = 120;

/** How long the evidence a finding keeps can be, whichever file it's from, which the agent's code may have written to */
const MAX_EVIDENCE = 300;

/**
 * What looks like a token, which a line that quotes a rejected credential may carry along: a bearer or basic one, one of
 * GitHub's, however it's named in the line, or the user and password of a URL
 */
const TOKENS = /\b[Bb]earer\s+[\w.~+/=-]+|\b[Bb]asic\s+(?=[\w+/-]*(?:[a-z][A-Z]|[\d+/=]))[\w+/-]{8,}={0,2}|(?:gh[pousr]_|github_pat_)\w+|(?<=:\/\/)[^/\s:@]+:[^/\s]+(?=@[^@\s/]*(?:[/\s]|$))/g;

/**
 * A line as a finding keeps it, whichever file it's from: on one line, without what looks like a token, and cut short.
 * Redacting comes first, so that a token can't survive by straddling the cut
 */
export function said(line: string): string {
    const redacted = line.replaceAll(TOKENS, match => (/^(?:bearer|basic)\s/i.test(match) ? `${ match.split(/\s/)[0] } [redacted]` : '[redacted]')).replaceAll(/\s+/g, ' ').trim();
    return [ ...redacted ].length > MAX_EVIDENCE ? `${ [ ...redacted ].slice(0, MAX_EVIDENCE).join('') }…` : redacted;
}

/** The line of an agent's log that says its service rejected the credential it was given, as GitHub's 401 "Bad credentials" does, or undefined */
export function credentialRejectedIn(log: string): string | undefined {
    return log.split('\n').map(line => line.trim()).find(line => /\bbad credentials\b/i.test(line) || (/\b401\b/.test(line) && /\bunauthori[sz]ed\b/i.test(line)));
}

/** The first line of a command, cut to what a finding says of it */
function commandSaid(command: string): string {
    const [ first ] = command.split('\n');
    return [ ...first ].length > MAX_COMMAND ? `${ [ ...first ].slice(0, MAX_COMMAND).join('') }…` : first;
}

/** What the run's files say, which findingsOf reads, as the scoring has them */
export interface FailureEvidence {
    /** The agent's exit code, and whether the timeout stopped it */
    readonly exitCode: number;
    readonly timedOut: boolean;
    /** What the agent's log, agent.log, says */
    readonly agentLog: string;
    /**
     * The harness's npm test: its exit code, what it printed, test.log, and how many requests the local API server got
     * from it, which it didn't get when it couldn't be reached
     */
    readonly test: { readonly exitCode: number, readonly log: string, readonly requests: number };
    /** The port of the local API server, which the tests' connections name */
    readonly port: number;
    /** What the agent's sandbox refused its shell commands, as shell.json has them */
    readonly sandboxDenials: readonly SandboxDenial[];
    /** Those refusals of the tests' paths that the agent's own call pointed elsewhere, which are its choice */
    readonly pointedElsewhere: readonly SandboxDenial[];
    /** The hosts other than the local API server the agent's tests were sent to, which its sandbox blocked */
    readonly testsSentTo: readonly string[];
    /** The line the agent's own tests printed that says they couldn't reach the local API server, which the stream has, or undefined */
    readonly localServerUnreachable: string | undefined;
}

/**
 * Everything the run's files say went wrong around it, once each, in the order of CAUSES: a credential its service
 * rejected, when the agent crashed; its npm test, when it failed, not reaching the local API server; and what its
 * sandbox refused or blocked: the project's tests or type check, other commands, and requests to other hosts. Whether
 * any of it stopped the run is failureOf's to say.
 */
export function findingsOf(run: FailureEvidence): Finding[] {
    const rejected = exitedWithError(run) === undefined ? undefined : credentialRejectedIn(run.agentLog);
    // the tests are the agent's code, which could print any line: one that says the server couldn't be reached is
    // believed only when the server got no request from them, which cuts the cheapest forgery, but doesn't prove the
    // line is the tests' honest report
    const harnessLine = run.test.exitCode === 0 || run.test.requests > 0 ? undefined : localServerUnreachableIn(run.test.log.split('\n').map(line => line.trim()).filter(line => line !== ''), run.port);
    const stopsTests = (denial: SandboxDenial) => denial.keepsChecksFromRunning() && ! run.pointedElsewhere.includes(denial);
    const denied = (cause: Cause, denials: readonly SandboxDenial[]): Finding[] =>
        denials.map(denial => ({ cause, evidence: said(`${ denial.line } (in: ${ commandSaid(denial.command) })`), file: 'shell.json' as const }));
    const found: Finding[] = [
        ...rejected === undefined ? [] : [ { cause: 'credential-rejected' as const, evidence: said(rejected), file: 'agent.log' as const } ],
        ...harnessLine === undefined ? [] : [ { cause: 'local-server-unreachable' as const, evidence: said(harnessLine), file: 'test.log' as const } ],
        ...run.localServerUnreachable === undefined ? [] : [ { cause: 'local-server-unreachable' as const, evidence: said(run.localServerUnreachable), file: 'stream.jsonl' as const } ],
        ...denied('tests-refused', run.sandboxDenials.filter(stopsTests)),
        ...denied('commands-refused', run.sandboxDenials.filter(denial => ! stopsTests(denial))),
        ...run.testsSentTo.map(host => ({ cause: 'requests-blocked' as const, evidence: said(host), file: 'shell.json' as const })),
    ];
    return [ ...new Map(found.map(finding => [ JSON.stringify(finding), finding ])).values() ];
}

/** How many of the findings that stopped a run a failure says, as a line of a log */
const SAID_FINDINGS = 3;

/**
 * Why the run couldn't run, whose problem it was, and what says so, or `undefined` when it could: the first of these
 * that the run's files show. Its credential was rejected, which keeps the agent from starting, or its npm test couldn't
 * reach the local API server, which are the evaluator's set-up. The agent attempted tool calls, and the sandbox
 * refused its tests or type check, which is the sandbox's. Or the agent's own: the stream couldn't be read, it crashed or
 * it never attempted a tool call, when nothing above says why. Tool calls that fail for other reasons, such as a command
 * that exited with an error, aren't a failure, and neither is what the sandbox refused of other commands: they're
 * scored by what the agent left. `attemptedToolCalls` is `undefined` when the stream couldn't be read, and `unreadable`
 * says why.
 */
export function failureOf({ findings, exitCode, timedOut, attemptedToolCalls, unreadable }: {
    findings: readonly Finding[], exitCode: number, timedOut: boolean, attemptedToolCalls: number | undefined, unreadable?: string,
}): Failure | undefined {
    const rejected = findings.find(({ cause }) => cause === 'credential-rejected');
    if (rejected) {
        return { outcome: 'setup-failure', why: `the agent's service rejected its credential: ${ rejected.evidence }; see ${ rejected.file }` };
    }
    const unreachable = findings.find(({ cause, file }) => cause === 'local-server-unreachable' && file === 'test.log');
    if (unreachable) {
        return { outcome: 'setup-failure', why: `npm test couldn't reach the local API server: ${ unreachable.evidence }; see ${ unreachable.file }` };
    }
    const refused = findings.filter(({ cause }) => cause === 'tests-refused');
    if (refused.length > 0 && (attemptedToolCalls ?? 0) > 0) {
        const more = refused.length - SAID_FINDINGS;
        return { outcome: 'sandbox-failure', why: `the sandbox refused the agent's tests or type check: ${ refused.slice(0, SAID_FINDINGS).map(({ evidence }) => evidence).join(' | ') }${ more > 0 ? `, and ${ more } more` : '' }; see ${ refused[0].file }` };
    }
    const why = attemptedToolCalls === undefined ? unreadable : agentFailureOf({ exitCode, timedOut, attemptedToolCalls });
    return why === undefined ? undefined : { outcome: 'agent-failure', why };
}

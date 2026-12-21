// Run records of one condition, made to a profile, for the specs of the summary and the comparison.
import type { RunRecord } from '../src/results/schemas.ts';

export type Agent = RunRecord['agent'];

interface Profile {
    /** correct runs, out of `of` */
    correct: number;
    /** the patterns' rules passed, out of 10 per run */
    conventions?: number;
    /** runs that loaded the right skills; none of them with `skills: false` */
    loaded?: number;
    /** whether the packages shipped skills */
    skills?: boolean;
    /** runs after the correct ones that the evaluator's set-up stopped, as a credential the agent's service rejected did */
    setupFailures?: number;
    /** runs after those whose agent attempted tool calls, and whose sandbox refused its tests or type check */
    sandboxFailures?: number;
    /** runs after those whose agent failed before doing any work: it attempted no tool call */
    agentFailures?: number;
    /** runs after those whose diff changed nothing in the project */
    noChanges?: number;
    /** runs the agent didn't finish before the timeout */
    timeouts?: number;
    /** runs whose stream didn't say which model they used */
    modelUnreported?: number;
    /** the models the runs report, in turn, as with a pin of "auto" */
    models?: string[];
    of?: number;
}

export const tokens = { input: 1000, cacheRead: 0, cacheWrite: 0, output: 100 };

/** `of` runs of an agent, in one condition: the first `correct` are correct, each passes `conventions` of 10 rules. */
export function runs(agent: Agent, { correct, conventions = 5, loaded, skills = true, setupFailures = 0, sandboxFailures = 0, agentFailures = 0, noChanges = 0, timeouts = 0, modelUnreported = 0, models, of = 24 }: Profile): RunRecord[] {
    return Array.from({ length: of }, (_, index) => {
        const run = { id: `${ agent }-${ index }`, agent, case: `case-${ index % 8 }`, repeat: Math.floor(index / 8) + 1 };
        const order = [ ...Array(correct).fill('correct'), ...Array(setupFailures).fill('setup-failure'), ...Array(sandboxFailures).fill('sandbox-failure'), ...Array(agentFailures).fill('agent-failure'), ...Array(noChanges).fill('no-change') ];
        const outcome: RunRecord['outcome'] = order[index] ?? 'incorrect';
        const attempted = outcome === 'agent-failure' || outcome === 'setup-failure' ? 0 : 3;
        const record: RunRecord = {
            ...run,
            outcome,
            failure: outcome.endsWith('-failure') ? `a ${ outcome }` : null,
            findings: [],
            agentExitCode: 0, timedOut: index < timeouts, durationMs: 60_000,
            tsc: { exitCode: 0 }, test: { exitCode: outcome === 'correct' ? 0 : 1 }, testAttempts: 1, unreachable: [],
            trace: {
                agentVersion: '1.0.0', models: index < modelUnreported ? [] : [ models?.[index % models.length] ?? 'claude-sonnet-5.5' ],
                modelAnswered: true, modelUnreported: index < modelUnreported, autoMode: null, completedToolCalls: attempted, attemptedToolCalls: attempted, shellCommands: [], skillReads: [], streamCutOff: false,
            },
            // as the agents report them: Kiro credits, without tokens; Copilot tokens, without credits; neither a cost
            usage: { credits: agent === 'kiro' ? 0.75 : null, premiumRequests: agent === 'copilot' ? 1 : null, nanoAiu: null, costUsd: null, tokens: agent === 'copilot' ? tokens : null },
            loading: skills
                ? { verdict: index < (loaded ?? of) ? 'pass' : 'fail', why: '', needed: [], read: [], missing: [], unshipped: [] }
                : { verdict: 'n/a', why: 'the packages shipped no skills', needed: [], read: [], missing: [], unshipped: [] },
            verdicts: Array.from({ length: 10 }, (__, rule) => ({ rule: `rule-${ rule }`, verdict: rule < conventions ? 'pass' as const : 'fail' as const, evidence: [] })),
            done: { wrongAnswers: { verdict: 'n/a', why: 'the case has no wrong answers', exitCode: null, answeredWrongly: 0 }, patterns: [] },
            environment: { agent: [], checksSandboxed: true, serverRequests: { agent: 0, checks: 0 }, testsSentTo: [] },
        };
        return record;
    });
}

import { describe, expect, it } from 'vitest';

import { Summary } from '../src/results/summary.ts';
import { type Agent, runs, tokens } from './records.ts';

const statsOf = (summary: Summary, agent: Agent) => summary.byAgent.get(agent)!;

describe('Summary', () => {

    const kiro = Summary.of(runs('kiro', { correct: 18, conventions: 6, loaded: 12 }));

    it('reports the counts behind every share', () => {
        expect(statsOf(kiro, 'kiro').correct).toEqual({ count: 18, of: 24 });
        expect(statsOf(kiro, 'kiro').conventions).toEqual({ count: 144, of: 240 });
        expect(statsOf(kiro, 'kiro').loading).toEqual({ count: 12, of: 24 });
    });

    it("leaves runs the evaluator's set-up stopped out of the correctness rate, and counts them", () => {
        const withFailures = statsOf(Summary.of(runs('kiro', { correct: 18, setupFailures: 4 })), 'kiro');

        expect(withFailures.correct).toEqual({ count: 18, of: 20 });
        expect(withFailures.setupFailures).toBe(4);
        expect(withFailures.conventions.of).toBe(200);
    });

    it("leaves runs whose agent's sandbox refused its tests out of the correctness rate, and counts them apart", () => {
        const stats = statsOf(Summary.of(runs('kiro', { correct: 18, sandboxFailures: 3 })), 'kiro');

        expect(stats).toMatchObject({ correct: { count: 18, of: 21 }, sandboxFailures: 3, setupFailures: 0 });
        expect(stats.conventions.of).toBe(210);
        expect(stats.loading).toEqual({ count: 21, of: 21 });
    });

    it('leaves runs whose agent crashed or attempted no tool call out of the correctness rate too, and counts them apart from the setup and sandbox failures', () => {
        const summary = Summary.of(runs('copilot', { correct: 12, setupFailures: 2, sandboxFailures: 1, agentFailures: 4 }));

        expect(statsOf(summary, 'copilot')).toMatchObject({ correct: { count: 12, of: 17 }, setupFailures: 2, sandboxFailures: 1, agentFailures: 4 });
        // a run that couldn't run didn't show what the agent does, so its code and the skills it loaded don't count
        expect(statsOf(summary, 'copilot').conventions.of).toBe(170);
        expect(statsOf(summary, 'copilot').loading).toEqual({ count: 17, of: 17 });
        expect(statsOf(summary, 'copilot').byModel['claude-sonnet-5.5']?.correct).toEqual({ count: 12, of: 17 });
        expect(summary.toMarkdown()).toMatch(/^\| copilot \| 24 \| 12\/17 \(71%\) \| 2 \| 1 \| 4 \|/m);
    });

    it('counts a run whose agent changed nothing as not correct, in the correctness rate, and counts them apart', () => {
        const summary = Summary.of(runs('kiro', { correct: 10, setupFailures: 2, agentFailures: 1, noChanges: 3, of: 16 }));

        expect(statsOf(summary, 'kiro')).toMatchObject({ correct: { count: 10, of: 13 }, setupFailures: 2, sandboxFailures: 0, agentFailures: 1, noChanges: 3 });
        expect(statsOf(summary, 'kiro').byModel['claude-sonnet-5.5']?.correct).toEqual({ count: 10, of: 13 });
        expect(summary.toMarkdown()).toMatch(/^\| kiro \| 16 \| 10\/13 \(77%\) \| 2 \| 0 \| 1 \| 3 \|/m);
    });

    it('says in its markdown what each failure means, and that the setup and sandbox failures are listed in the comparison', () => {
        const markdown = Summary.of(runs('kiro', { correct: 2, of: 2 })).toMarkdown();

        expect(markdown).toContain('| Agent | Runs | Correct | Setup failures | Sandbox failures | Agent failures | No change |');
        expect(markdown).toContain('Failures to look into');
    });

    it('counts the failed runs in the mean time', () => {
        const all = runs('kiro', { correct: 2, setupFailures: 1, agentFailures: 1, of: 4 }).map((record, index) => ({ ...record, durationMs: (index + 1) * 1000 }));

        expect(statsOf(Summary.of(all), 'kiro').meanDurationMs).toBe(2500);
    });

    it('breaks the results down by the mix of models each run used, when it used more than one', () => {
        const mixed = runs('copilot', { correct: 12 }).map((record, index) => (index % 2 === 1 ? { ...record, trace: { ...record.trace!, models: [ 'gpt-6', 'claude-sonnet-5.5' ] } } : record));

        expect(Object.keys(statsOf(Summary.of(mixed), 'copilot').byModel)).toEqual([ 'claude-sonnet-5.5', 'claude-sonnet-5.5 + gpt-6' ]);
    });

    it('breaks the results down by the model each run reports, as with a pin of "auto"', () => {
        const auto = Summary.of(runs('copilot', { correct: 12, models: [ 'claude-sonnet-5.5', 'gpt-6' ], modelUnreported: 2 }));

        expect(statsOf(auto, 'copilot').byModel).toEqual({
            '': { runs: 2, correct: { count: 2, of: 2 } },
            'claude-sonnet-5.5': { runs: 11, correct: { count: 5, of: 11 } },
            'gpt-6': { runs: 11, correct: { count: 5, of: 11 } },
        });
        expect(auto.toMarkdown()).toContain('| copilot | gpt-6 | 11 | 5/11 (45%) |');
        expect(auto.toMarkdown()).toContain('| copilot | (not reported) | 2 | 2/2 (100%) |');
    });

    it("counts the runs the agent didn't finish before the timeout, and those whose stream didn't say which model they used", () => {
        expect(statsOf(Summary.of(runs('kiro', { correct: 18, timeouts: 3 })), 'kiro').timeouts).toBe(3);
        expect(statsOf(Summary.of(runs('kiro', { correct: 18, modelUnreported: 2 })), 'kiro').modelUnreported).toBe(2);
    });

    it("counts a run without a trace, whose agent left a stream that couldn't be read, as one that didn't say which model it used", () => {
        const unread = runs('kiro', { correct: 18 }).map((record, index) => index === 23 ? { ...record, outcome: 'agent-failure' as const, trace: null } : record);

        expect(statsOf(Summary.of(unread), 'kiro').modelUnreported).toBe(1);
        expect(Object.keys(statsOf(Summary.of(unread), 'kiro').byModel)).toEqual([ '', 'claude-sonnet-5.5' ]);
    });

    it('counts, by agent, the runs that sent their tests to another host than the local API server, which only named them', () => {
        const sent = runs('kiro', { correct: 18 }).map((record, index) => index < 3 ? { ...record, environment: { ...record.environment, testsSentTo: [ 'api.mathjs.org' ] } } : record);
        const summary = Summary.of([ ...sent, ...runs('copilot', { correct: 18 }) ]);

        expect([ statsOf(summary, 'kiro').testsSentElsewhere, statsOf(summary, 'copilot').testsSentElsewhere ]).toEqual([ 3, 0 ]);
        expect(summary.toMarkdown()).toContain('| kiro | 3 | 0 |');
        expect(summary.toMarkdown()).toContain('| copilot | 0 | 0 |');
    });

    it("counts, by agent, the runs of cases that need no skill file that read one, which isn't wrong, and which their loading leaves out", () => {
        const needingNone = runs('copilot', { correct: 18 }).map((record, index) => index < 2
            ? { ...record, loading: { verdict: 'n/a' as const, why: 'the case needs no skill file; the run read 1 skill file', needed: [], read: [ 'serenity-js-screenplay/SKILL.md' ], missing: [], unshipped: [] } }
            : index < 5 ? { ...record, loading: { verdict: 'n/a' as const, why: 'the case needs no skill file; the run read none', needed: [], read: [], missing: [], unshipped: [] } } : record);
        // a run whose packages shipped none of the files its case needs read what it could, which isn't a needless read
        const unshipped = { ...needingNone[6], loading: { verdict: 'n/a' as const, why: '', needed: [], read: [ 'serenity-js-screenplay/SKILL.md' ], missing: [], unshipped: [ '@serenity-js/mocha/serenity-js-writing-tests/SKILL.md' ] } };
        const summary = Summary.of([ ...needingNone.slice(0, 6), unshipped, ...needingNone.slice(7) ]);

        expect(statsOf(summary, 'copilot').readSkillsNotNeeded).toBe(2);
        expect(summary.toMarkdown()).toContain('| copilot | 0 | 2 |');
    });

    it('reports conventions for the correct runs on their own', () => {
        expect(statsOf(kiro, 'kiro').conventionsOfCorrect).toEqual({ count: 108, of: 180 });
    });

    it("doesn't report loading where the packages shipped no skills", () => {
        expect(statsOf(Summary.of(runs('kiro', { correct: 12, skills: false })), 'kiro').loading).toBeUndefined();
    });

    it("reports the credits Kiro used, and no tokens or dollars, which it reports none of; and Copilot's tokens, and no credits", () => {
        expect(statsOf(kiro, 'kiro')).toMatchObject({ totalCredits: 18, meanDurationMs: 60_000 });
        expect(statsOf(kiro, 'kiro').meanTokens).toBeUndefined();
        expect(statsOf(kiro, 'kiro').totalCostUsd).toBeUndefined();
        expect(statsOf(Summary.of(runs('copilot', { correct: 18 })), 'copilot')).toMatchObject({ meanTokens: 1100, totalCredits: undefined });
    });

    it('takes the mean tokens over the runs that report them only', () => {
        const some = runs('copilot', { correct: 4, of: 4 }).map((record, index) => ({ ...record, usage: { ...record.usage, tokens: index < 2 ? { ...tokens, output: 1000 * index } : null } }));

        expect(statsOf(Summary.of(some), 'copilot').meanTokens).toBe(1500);
    });

    it('reports no credits, and no cost, when any run of an agent lacks them', () => {
        const all = runs('kiro', { correct: 4, of: 4 }).map((record, index) => ({ ...record, usage: { ...record.usage, credits: index === 0 ? null : 1, costUsd: index === 0 ? null : 0.5 } }));

        expect(statsOf(Summary.of(all), 'kiro')).toMatchObject({ totalCredits: undefined, totalCostUsd: undefined });
    });

    it("shows n/a for what an agent doesn't report, a cost in dollars to two decimals, and a share of nothing as 0/0 (0%)", () => {
        const costed = runs('kiro', { correct: 0, agentFailures: 2, of: 2 }).map(record => ({ ...record, usage: { ...record.usage, costUsd: 0.125 } }));

        expect(Summary.of(costed).toMarkdown()).toMatch(/^\| kiro \| 2 \| 0\/0 \(0%\) \|.*\| n\/a \| 60 s \| 1\.50 \| \$0\.25 \|$/m);
        expect(Summary.of(runs('copilot', { correct: 18 })).toMarkdown()).toMatch(/^\| copilot \|.*\| 1100 \| 60 s \| n\/a \| n\/a \|$/m);
    });

    it("counts a run's rules as its verdicts give them, and ends with how many runs there were", () => {
        const summary = Summary.of(runs('kiro', { correct: 2, conventions: 5, of: 2 }));

        expect(statsOf(summary, 'kiro').conventions).toEqual({ count: 10, of: 20 });
        // a rule that doesn't apply to a run is no rule it passed or failed
        const notApplying = runs('kiro', { correct: 2, conventions: 5, of: 2 }).map(record => ({ ...record, verdicts: record.verdicts.map((verdict, index) => index === 9 ? { ...verdict, verdict: 'n/a' as const } : verdict) }));
        expect(statsOf(Summary.of(notApplying), 'kiro').conventions).toEqual({ count: 10, of: 18 });
        expect(summary.toMarkdown().trimEnd().split('\n').at(-1)).toBe('2 runs.');
        expect(Summary.of(runs('kiro', { correct: 1, of: 1 })).toMarkdown().trimEnd().split('\n').at(-1)).toBe('1 run.');
    });

    it('lists the agents in the order the harness knows them, each with its own statistics, as JSON too', () => {
        const both = Summary.of([ ...runs('copilot', { correct: 1, of: 1 }), ...runs('kiro', { correct: 1, of: 1 }) ]);

        expect([ ...both.byAgent.keys() ]).toEqual([ 'kiro', 'copilot' ]);
        expect(JSON.parse(JSON.stringify(both))).toEqual({ runs: 2, byAgent: { kiro: expect.objectContaining({ runs: 1 }), copilot: expect.objectContaining({ runs: 1 }) } });
    });
});

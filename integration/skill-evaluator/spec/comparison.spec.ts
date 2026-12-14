import { describe, expect, it } from 'vitest';

import { Comparison } from '../src/results/comparison.ts';
import type { RunRecord } from '../src/results/schemas.ts';
import { runs } from './records.ts';

const THRESHOLDS = { minPairs: 10, minLoadingPercent: 80, conventionsAllowancePoints: 5 };

/** The comparison of `withSkills` and `withoutSkills`, by `thresholds` */
const compare = (withSkills: RunRecord[], withoutSkills: RunRecord[], thresholds = THRESHOLDS) => Comparison.of(withSkills, withoutSkills, thresholds);

/** `records` with every run's trace naming `model`, and `version` */
const answeredBy = (records: RunRecord[], model: string, version = '1.0.0') => records.map(record => ({ ...record, trace: { ...record.trace!, models: [ model ], agentVersion: version } }));

describe('the comparison of the conditions, with skills and without', () => {

    const withSkills = [ ...runs('kiro', { correct: 18, conventions: 7, loaded: 12 }), ...runs('copilot', { correct: 12, conventions: 5, loaded: 6 }) ];
    const withoutSkills = [ ...runs('kiro', { correct: 12, conventions: 4, skills: false }), ...runs('copilot', { correct: 12, conventions: 5, skills: false }) ];

    it("sets each agent's correct runs and conventions with skills beside those without, with the difference in points", () => {
        const kiro = compare(withSkills, withoutSkills).byAgent.get('kiro')!;

        expect(kiro).toMatchObject({
            correct: { withSkills: { count: 18, of: 24 }, withoutSkills: { count: 12, of: 24 }, points: 25 },
            conventions: { withSkills: { count: 168, of: 240 }, withoutSkills: { count: 96, of: 240 }, points: 30 },
            loading: { count: 12, of: 24 },
            drift: [],
        });
    });

    it('shows them as a table, the difference signed, and says when no agent drifted', () => {
        const markdown = compare(withSkills, withoutSkills).toMarkdown();

        expect(markdown).toContain('| kiro | 18/24 (75%) | 12/24 (50%) | +25 | 168/240 (70%) | 96/240 (40%) | +30 | 12/24 (50%) |');
        expect(markdown).toContain('| copilot | 12/24 (50%) | 12/24 (50%) | 0 | 120/240 (50%) | 120/240 (50%) | 0 | 6/24 (25%) |');
        expect(markdown).toContain('Every agent answered with the same models, at the same versions, in the runs compared in both conditions.');
    });

    it("flags an agent whose models or version differ between the conditions, so that the difference isn't taken for the skills'", () => {
        const drifted = compare(
            [ ...answeredBy(runs('kiro', { correct: 18 }), 'claude-sonnet-5.5', '3.5.0'), ...runs('copilot', { correct: 12 }) ],
            [ ...answeredBy(runs('kiro', { correct: 12, skills: false }), 'claude-sonnet-5.6', '3.6.0'), ...runs('copilot', { correct: 12, skills: false }) ],
        );

        expect(drifted.byAgent.get('kiro')!.drift).toEqual([
            'models: claude-sonnet-5.5 with skills, claude-sonnet-5.6 without',
            'versions: 3.5.0 with skills, 3.6.0 without',
        ]);
        expect(drifted.byAgent.get('copilot')!.drift).toEqual([]);
        expect(drifted.toMarkdown()).toContain("- **kiro**: models: claude-sonnet-5.5 with skills, claude-sonnet-5.6 without; versions: 3.5.0 with skills, 3.6.0 without. Its difference may be the model's, not the skills'.");
    });

    it("counts a run whose agent changed nothing as not correct, in both conditions' rates, as the summary does", () => {
        const comparison = Comparison.of(runs('kiro', { correct: 6, noChanges: 2, of: 8 }), runs('kiro', { correct: 4, noChanges: 4, of: 8, skills: false }));

        expect(comparison.byAgent.get('kiro')!.correct).toEqual({ withSkills: { count: 6, of: 8 }, withoutSkills: { count: 4, of: 8 }, points: 25 });
    });

    it('gives no difference where a condition has no run to count, rather than take its 0/0 for 0%', () => {
        const comparison = compare(runs('kiro', { correct: 0, networkFailures: 4, of: 4 }), runs('kiro', { correct: 3, of: 4, skills: false }));

        expect(comparison.byAgent.get('kiro')!.correct).toEqual({ withSkills: { count: 0, of: 0 }, withoutSkills: { count: 3, of: 4 }, points: null });
        expect(comparison.toMarkdown()).toContain('| kiro | 0/0 (0%) | 3/4 (75%) | n/a |');
    });

    it('compares only the agents that ran in both conditions, and names those that ran in one', () => {
        const comparison = compare(runs('kiro', { correct: 18 }), [ ...runs('kiro', { correct: 12, skills: false }), ...runs('copilot', { correct: 12, skills: false }) ]);

        expect([ ...comparison.byAgent.keys() ]).toEqual([ 'kiro' ]);
        expect(comparison.toMarkdown()).toContain('copilot ran in one condition only, so it has no comparison.');
        expect(compare(runs('kiro', { correct: 1, of: 1 }), []).toMarkdown()).not.toContain('Every agent answered');
    });

    it('counts only the cases, agents and repeats that ran in both conditions, and lists the runs without their pair in the other', () => {
        const comparison = compare(runs('kiro', { correct: 3, of: 3 }), runs('kiro', { correct: 0, of: 2, skills: false }).map(record => ({ ...record, id: `${ record.id }-without` })));

        expect(comparison.byAgent.get('kiro')!.correct).toEqual({ withSkills: { count: 2, of: 2 }, withoutSkills: { count: 0, of: 2 }, points: 100 });
        expect(comparison.unpaired).toEqual([ { id: 'kiro-2', agent: 'kiro', case: 'case-2', repeat: 1, condition: 'with-skills' } ]);
        expect(comparison.toMarkdown()).toContain('- kiro-2: kiro on case-2, repeat 1, with skills');
    });

    it('compares an agent whose runs in the two conditions pair up nowhere as one with no run to count, and lists its runs, either side, as unpaired', () => {
        const withSkills = runs('kiro', { correct: 1, of: 1 });
        const withoutSkills = runs('kiro', { correct: 1, of: 2, skills: false }).slice(1).map(record => ({ ...record, id: `${ record.id }-without` }));

        const comparison = compare(withSkills, withoutSkills);

        expect(comparison.byAgent.get('kiro')!.correct).toEqual({ withSkills: { count: 0, of: 0 }, withoutSkills: { count: 0, of: 0 }, points: null });
        expect(comparison.unpaired.map(({ id, condition }) => `${ id } ${ condition }`)).toEqual([ 'kiro-0 with-skills', 'kiro-1-without without-skills' ]);
        expect(JSON.parse(JSON.stringify(comparison)).unpaired).toHaveLength(2);
    });

    it('is JSON too, by agent', () => {
        const json = JSON.parse(JSON.stringify(compare(withSkills, withoutSkills)));

        expect(Object.keys(json.byAgent)).toEqual([ 'kiro', 'copilot' ]);
        expect(json.byAgent.kiro.correct.points).toBe(25);
    });
});

describe("the comparison's verdict", () => {

    const thresholds = THRESHOLDS;

    /** `records` with each run passing `passed(index)` of its 10 rules, and failing the rest */
    const passing = (records: RunRecord[], passed: (index: number) => number) => records.map((record, index) => ({
        ...record,
        verdicts: record.verdicts.map((verdict, rule) => ({ ...verdict, verdict: rule < passed(index) ? 'pass' as const : 'fail' as const })),
    }));
    const verdictOf = (withSkills: RunRecord[], withoutSkills: RunRecord[], given = thresholds) => compare(withSkills, withoutSkills, given);
    /** `records` with none of the rules applying to any of them */
    const noRuleApplying = (records: RunRecord[]) => records.map(record => ({ ...record, verdicts: record.verdicts.map(verdict => ({ ...verdict, verdict: 'n/a' as const })) }));

    it('passes an agent whose runs with skills load what their cases need, are correct as often, and follow the conventions as well, as without', () => {
        const comparison = verdictOf(runs('kiro', { correct: 12, conventions: 5, loaded: 20 }), runs('kiro', { correct: 12, conventions: 5, skills: false }));

        expect(comparison.byAgent.get('kiro')!.verdict).toMatchObject({ verdict: 'pass', pairs: 24, failed: [] });
        expect(comparison.overall).toMatchObject({ verdict: 'pass', pairs: 24, failed: [] });
    });

    it('passes at each threshold exactly: loading at 80%, as many correct runs, and conventions 5 points lower', () => {
        const comparison = verdictOf(
            runs('kiro', { correct: 6, conventions: 5, loaded: 8, of: 10 }),
            passing(runs('kiro', { correct: 6, skills: false, of: 10 }), index => index % 2 === 0 ? 6 : 5),
        );

        expect(comparison.byAgent.get('kiro')!.verdict).toMatchObject({ verdict: 'pass', failed: [] });
    });

    it('fails an agent whose runs with skills load what their cases need in fewer than 80% of them, saying by how much', () => {
        const comparison = verdictOf(runs('kiro', { correct: 12, loaded: 18 }), runs('kiro', { correct: 12, skills: false }));

        expect(comparison.byAgent.get('kiro')!.verdict).toMatchObject({ verdict: 'fail', failed: [
            'loading passed in 18 of the 24 runs whose case needs a skill file the packages ship, 75%, 5 points below the 80% it needs',
        ] });
    });

    it("fails an agent whose runs with skills have no case that needs a skill file the packages ship, whose loading can't pass", () => {
        const comparison = verdictOf(runs('kiro', { correct: 12, skills: false }), runs('kiro', { correct: 12, skills: false }));

        expect(comparison.byAgent.get('kiro')!.verdict).toMatchObject({ verdict: 'fail', failed: [
            "loading can't pass: no run with skills was scored on it, as none needed a skill file the packages ship, or none could be scored",
        ] });
    });

    it('passes the pattern rules at exactly 5 points lower, however the shares round, as 10 of 300 against 25 of 300 do', () => {
        const comparison = verdictOf(
            passing(runs('kiro', { correct: 12, of: 30 }), index => index < 10 ? 1 : 0),
            passing(runs('kiro', { correct: 12, of: 30, skills: false }), index => index < 25 ? 1 : 0),
        );

        expect(comparison.byAgent.get('kiro')!.verdict).toMatchObject({ verdict: 'pass', failed: [] });
    });

    it('fails an agent to none of whose runs with skills a pattern rule applied, though rules applied without', () => {
        const comparison = verdictOf(noRuleApplying(runs('kiro', { correct: 12 })), runs('kiro', { correct: 12, conventions: 5, skills: false }));

        expect(comparison.byAgent.get('kiro')!.verdict.failed).toEqual([
            'no pattern rule applied to a run with skills, though they passed 50% of the times they applied without (120 of 240)',
        ]);
    });

    it('passes the pattern rules where none applied without skills, with nothing to compare them with, or in either condition', () => {
        expect(verdictOf(runs('kiro', { correct: 12, conventions: 1 }), noRuleApplying(runs('kiro', { correct: 12, skills: false }))).overall.verdict).toBe('pass');
        expect(verdictOf(noRuleApplying(runs('kiro', { correct: 12 })), noRuleApplying(runs('kiro', { correct: 12, skills: false }))).overall.verdict).toBe('pass');
    });

    it('fails an agent with fewer correct runs with skills than without, saying how many fewer', () => {
        const comparison = verdictOf(runs('kiro', { correct: 10 }), runs('kiro', { correct: 12, skills: false }));

        expect(comparison.byAgent.get('kiro')!.verdict).toMatchObject({ verdict: 'fail', failed: [ '10 correct runs with skills, 12 without: 2 fewer' ] });
    });

    it('fails an agent whose runs with skills pass the pattern rules more than 5 points less often than without, saying by how much', () => {
        const comparison = verdictOf(runs('kiro', { correct: 12, conventions: 4 }), runs('kiro', { correct: 12, conventions: 5, skills: false }));

        expect(comparison.byAgent.get('kiro')!.verdict).toMatchObject({ verdict: 'fail', failed: [
            'the pattern rules passed 40% of the times they applied with skills (96 of 240), 50% without (120 of 240): 10 points lower, 5 more than the 5 it allows',
        ] });
    });

    it('names every criterion that failed, in turn', () => {
        const comparison = verdictOf(runs('kiro', { correct: 10, conventions: 4, loaded: 18 }), runs('kiro', { correct: 12, conventions: 5, skills: false }));

        expect(comparison.byAgent.get('kiro')!.verdict.failed).toEqual([
            'loading passed in 18 of the 24 runs whose case needs a skill file the packages ship, 75%, 5 points below the 80% it needs',
            '10 correct runs with skills, 12 without: 2 fewer',
            'the pattern rules passed 40% of the times they applied with skills (96 of 240), 50% without (120 of 240): 10 points lower, 5 more than the 5 it allows',
        ]);
    });

    it('is too small to decide with fewer than 10 pairs of runs, counting only those of a case, agent and repeat that ran in both conditions', () => {
        const comparison = verdictOf(runs('kiro', { correct: 0, of: 12 }), runs('kiro', { correct: 9, of: 9, skills: false }));

        expect(comparison.byAgent.get('kiro')!.verdict).toMatchObject({ verdict: 'too small to decide', pairs: 9, failed: [] });
        expect(comparison.overall).toMatchObject({ verdict: 'too small to decide', pairs: 9 });
    });

    it("decides overall over every agent's paired runs together, which can be enough where each agent's alone aren't", () => {
        const comparison = verdictOf(
            [ ...runs('kiro', { correct: 5, of: 6 }), ...runs('copilot', { correct: 5, of: 6 }) ],
            [ ...runs('kiro', { correct: 5, of: 6, skills: false }), ...runs('copilot', { correct: 4, of: 6, skills: false }) ],
        );

        expect([ ...comparison.byAgent.values() ].map(({ verdict }) => verdict.verdict)).toEqual([ 'too small to decide', 'too small to decide' ]);
        expect(comparison.overall).toMatchObject({ verdict: 'pass', pairs: 12 });
    });

    it("decides overall on every agent's loading that was scored, so one agent's loading that couldn't be doesn't fail it", () => {
        const comparison = verdictOf([ ...runs('kiro', { correct: 6, of: 12, skills: false }), ...runs('copilot', { correct: 6, of: 12 }) ], [ ...runs('kiro', { correct: 6, of: 12, skills: false }), ...runs('copilot', { correct: 6, of: 12, skills: false }) ]);

        expect(comparison.byAgent.get('kiro')!.verdict.verdict).toBe('fail');
        expect(comparison.overall).toMatchObject({ verdict: 'pass', pairs: 24 });
    });

    it('is too small to decide, on no pairs, where no agent ran in both conditions', () => {
        expect(verdictOf(runs('kiro', { correct: 12 }), runs('copilot', { correct: 12, skills: false })).overall).toMatchObject({ verdict: 'too small to decide', pairs: 0 });
    });

    it("fails overall when every agent's runs together fail a criterion, though one agent's pass it", () => {
        const comparison = verdictOf(
            [ ...runs('kiro', { correct: 12 }), ...runs('copilot', { correct: 6 }) ],
            [ ...runs('kiro', { correct: 10, skills: false }), ...runs('copilot', { correct: 10, skills: false }) ],
        );

        expect(comparison.byAgent.get('kiro')!.verdict.verdict).toBe('pass');
        expect(comparison.byAgent.get('copilot')!.verdict.failed).toEqual([ '6 correct runs with skills, 10 without: 4 fewer' ]);
        expect(comparison.overall).toMatchObject({ verdict: 'fail', failed: [ '18 correct runs with skills, 20 without: 2 fewer' ] });
    });

    describe('of an agent that drifted between the conditions', () => {

        // the models a recorded evaluation's Copilot answered with, with a pin of "auto": 12 pairs, each with its own choice
        const recorded = { withSkills: [ 'gpt-6-luna', 'mai-code-2-flash' ], withoutSkills: [ 'copilot-search-a', 'gpt-6-luna', 'mai-code-2-flash' ] };
        const said = 'models: gpt-6-luna, mai-code-2-flash with skills, copilot-search-a, gpt-6-luna, mai-code-2-flash without';

        it('is too small to decide, rather than a pass, naming what drifted, and so is the verdict overall', () => {
            const comparison = verdictOf(
                [ ...runs('kiro', { correct: 12, loaded: 20 }), ...runs('copilot', { correct: 12, loaded: 20, models: recorded.withSkills }) ],
                [ ...runs('kiro', { correct: 12, skills: false }), ...runs('copilot', { correct: 12, skills: false, models: recorded.withoutSkills }) ],
            );

            expect(comparison.byAgent.get('copilot')!.drift).toEqual([ said ]);
            expect(comparison.byAgent.get('copilot')!.verdict).toMatchObject({
                verdict: 'too small to decide', pairs: 24, failed: [],
                undecided: [ 'its models differ between the conditions: gpt-6-luna, mai-code-2-flash with skills, copilot-search-a, gpt-6-luna, mai-code-2-flash without' ],
            });
            expect(comparison.byAgent.get('kiro')!.verdict).toMatchObject({ verdict: 'pass', undecided: [] });
            expect(comparison.overall).toMatchObject({
                verdict: 'too small to decide', pairs: 48, failed: [],
                undecided: [ "copilot's models differ between the conditions: gpt-6-luna, mai-code-2-flash with skills, copilot-search-a, gpt-6-luna, mai-code-2-flash without" ],
            });
            expect(comparison.toMarkdown()).toContain('- **copilot** is too small to decide: its models differ between the conditions: gpt-6-luna, mai-code-2-flash with skills, copilot-search-a, gpt-6-luna, mai-code-2-flash without.');
            expect(comparison.toMarkdown()).toContain('| overall | 48 | too small to decide |');
        });

        it('is too small to decide when its version differs, too', () => {
            const comparison = verdictOf(answeredBy(runs('kiro', { correct: 12, loaded: 20 }), 'claude-sonnet-5.5', '3.10.2'), answeredBy(runs('kiro', { correct: 12, skills: false }), 'claude-sonnet-5.5', '3.10.3'));

            expect(comparison.overall).toMatchObject({ verdict: 'too small to decide', undecided: [ "kiro's versions differ between the conditions: 3.10.2 with skills, 3.10.3 without" ] });
        });

        it('still fails, as a criterion that failed is named, whatever drifted', () => {
            // as the recorded evaluation's Copilot loaded what its cases need in 3 of its 12 runs with skills
            const comparison = verdictOf(runs('copilot', { correct: 12, loaded: 6, models: recorded.withSkills }), runs('copilot', { correct: 12, skills: false, models: recorded.withoutSkills }));

            expect(comparison.byAgent.get('copilot')!.verdict).toMatchObject({ verdict: 'fail', undecided: [] });
            expect(comparison.overall.verdict).toBe('fail');
        });
    });

    it('names what drifted, too, when it is too small to decide with too few pairs of runs', () => {
        const comparison = verdictOf(answeredBy(runs('kiro', { correct: 9, of: 9 }), 'claude-sonnet-5.5'), answeredBy(runs('kiro', { correct: 9, of: 9, skills: false }), 'claude-sonnet-5.6'));

        expect(comparison.overall.undecided).toEqual([
            '9 pairs of runs, fewer than the 10 it needs',
            "kiro's models differ between the conditions: claude-sonnet-5.5 with skills, claude-sonnet-5.6 without",
        ]);
    });

    it('says why it is too small to decide with too few pairs of runs', () => {
        const comparison = verdictOf(runs('kiro', { correct: 9, of: 9 }), runs('kiro', { correct: 9, of: 9, skills: false }));

        expect(comparison.overall).toMatchObject({ verdict: 'too small to decide', undecided: [ '9 pairs of runs, fewer than the 10 it needs' ] });
        expect(comparison.toMarkdown()).toContain('- **overall** is too small to decide: 9 pairs of runs, fewer than the 10 it needs.');
    });

    it('takes the thresholds it is given', () => {
        const withSkills = runs('kiro', { correct: 12, conventions: 4, loaded: 20 });
        const withoutSkills = runs('kiro', { correct: 12, conventions: 5, skills: false });

        expect(verdictOf(withSkills, withoutSkills, { ...thresholds, minPairs: 25 }).overall.verdict).toBe('too small to decide');
        expect(verdictOf(withSkills, withoutSkills, { ...thresholds, conventionsAllowancePoints: 10 }).overall.verdict).toBe('pass');
        expect(verdictOf(withSkills, withoutSkills, { ...thresholds, conventionsAllowancePoints: 10, minLoadingPercent: 90 }).overall.failed).toEqual([
            'loading passed in 20 of the 24 runs whose case needs a skill file the packages ship, 83.3%, 6.7 points below the 90% it needs',
        ]);
    });

    it('ends comparison.md with the verdicts, each failure named, and the thresholds; and puts them in comparison.json', () => {
        const comparison = verdictOf(
            [ ...runs('kiro', { correct: 12, loaded: 20 }), ...runs('copilot', { correct: 10, loaded: 20 }) ],
            [ ...runs('kiro', { correct: 12, skills: false }), ...runs('copilot', { correct: 12, skills: false }) ],
        );

        expect(comparison.toMarkdown().trimEnd().split('\n').slice(-12)).toEqual([
            '## Verdict',
            '',
            '| | Paired runs | Verdict |',
            '|---|---|---|',
            '| kiro | 24 | pass |',
            '| copilot | 24 | fail |',
            '| overall | 48 | fail |',
            '',
            '- **copilot** fails: 10 correct runs with skills, 12 without: 2 fewer.',
            '- **overall** fails: 22 correct runs with skills, 24 without: 2 fewer.',
            '',
            "Each passes with at least 10 pairs of runs, of the same case, agent and repeat in both conditions, and the same models and versions of each agent in both, when its runs with skills load the skill files their cases need that the packages ship in at least 80% of them, are correct no less often than without, and pass the pattern rules that apply no more than 5 points less often than without. The verdict is a finding, so run's exit code doesn't depend on it.",
        ]);
        expect(JSON.parse(JSON.stringify(comparison))).toMatchObject({
            byAgent: { kiro: { verdict: { verdict: 'pass', pairs: 24, failed: [], undecided: [] } }, copilot: { verdict: { verdict: 'fail', pairs: 24 } } },
            overall: { verdict: 'fail', pairs: 48, failed: [ '22 correct runs with skills, 24 without: 2 fewer' ] },
            thresholds,
        });
    });
});

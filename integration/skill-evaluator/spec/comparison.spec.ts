import { describe, expect, it } from 'vitest';

import { Comparison } from '../src/results/comparison.ts';
import type { RunRecord } from '../src/results/schemas.ts';
import { runs } from './records.ts';

/** `records` with every run's trace naming `model`, and `version` */
const answeredBy = (records: RunRecord[], model: string, version = '1.0.0') => records.map(record => ({ ...record, trace: { ...record.trace!, models: [ model ], agentVersion: version } }));

describe('the comparison of the conditions, with skills and without', () => {

    const withSkills = [ ...runs('kiro', { correct: 18, conventions: 7, loaded: 12 }), ...runs('copilot', { correct: 12, conventions: 5, loaded: 6 }) ];
    const withoutSkills = [ ...runs('kiro', { correct: 12, conventions: 4, skills: false }), ...runs('copilot', { correct: 12, conventions: 5, skills: false }) ];

    it("sets each agent's correct runs and conventions with skills beside those without, with the difference in points", () => {
        const kiro = Comparison.of(withSkills, withoutSkills).byAgent.get('kiro')!;

        expect(kiro).toMatchObject({
            correct: { withSkills: { count: 18, of: 24 }, withoutSkills: { count: 12, of: 24 }, points: 25 },
            conventions: { withSkills: { count: 168, of: 240 }, withoutSkills: { count: 96, of: 240 }, points: 30 },
            loading: { count: 12, of: 24 },
            drift: [],
        });
    });

    it('shows them as a table, the difference signed, and says when no agent drifted', () => {
        const markdown = Comparison.of(withSkills, withoutSkills).toMarkdown();

        expect(markdown).toContain('| kiro | 18/24 (75%) | 12/24 (50%) | +25 | 168/240 (70%) | 96/240 (40%) | +30 | 12/24 (50%) |');
        expect(markdown).toContain('| copilot | 12/24 (50%) | 12/24 (50%) | 0 | 120/240 (50%) | 120/240 (50%) | 0 | 6/24 (25%) |');
        expect(markdown).toContain('Every agent answered with the same models, at the same versions, in the runs compared in both conditions.');
    });

    it("flags an agent whose models or version differ between the conditions, so that the difference isn't taken for the skills'", () => {
        const drifted = Comparison.of(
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
        const comparison = Comparison.of(runs('kiro', { correct: 0, networkFailures: 4, of: 4 }), runs('kiro', { correct: 3, of: 4, skills: false }));

        expect(comparison.byAgent.get('kiro')!.correct).toEqual({ withSkills: { count: 0, of: 0 }, withoutSkills: { count: 3, of: 4 }, points: null });
        expect(comparison.toMarkdown()).toContain('| kiro | 0/0 (0%) | 3/4 (75%) | n/a |');
    });

    it('compares only the agents that ran in both conditions, and names those that ran in one', () => {
        const comparison = Comparison.of(runs('kiro', { correct: 18 }), [ ...runs('kiro', { correct: 12, skills: false }), ...runs('copilot', { correct: 12, skills: false }) ]);

        expect([ ...comparison.byAgent.keys() ]).toEqual([ 'kiro' ]);
        expect(comparison.toMarkdown()).toContain('copilot ran in one condition only, so it has no comparison.');
        expect(Comparison.of(runs('kiro', { correct: 1, of: 1 }), []).toMarkdown()).not.toContain('Every agent answered');
    });

    it('counts only the cases, agents and repeats that ran in both conditions, and lists the runs without their pair in the other', () => {
        const comparison = Comparison.of(runs('kiro', { correct: 3, of: 3 }), runs('kiro', { correct: 0, of: 2, skills: false }).map(record => ({ ...record, id: `${ record.id }-without` })));

        expect(comparison.byAgent.get('kiro')!.correct).toEqual({ withSkills: { count: 2, of: 2 }, withoutSkills: { count: 0, of: 2 }, points: 100 });
        expect(comparison.unpaired).toEqual([ { id: 'kiro-2', agent: 'kiro', case: 'case-2', repeat: 1, condition: 'with-skills' } ]);
        expect(comparison.toMarkdown()).toContain('- kiro-2: kiro on case-2, repeat 1, with skills');
    });

    it('compares an agent whose runs in the two conditions pair up nowhere as one with no run to count, and lists its runs, either side, as unpaired', () => {
        const withSkills = runs('kiro', { correct: 1, of: 1 });
        const withoutSkills = runs('kiro', { correct: 1, of: 2, skills: false }).slice(1).map(record => ({ ...record, id: `${ record.id }-without` }));

        const comparison = Comparison.of(withSkills, withoutSkills);

        expect(comparison.byAgent.get('kiro')!.correct).toEqual({ withSkills: { count: 0, of: 0 }, withoutSkills: { count: 0, of: 0 }, points: null });
        expect(comparison.unpaired.map(({ id, condition }) => `${ id } ${ condition }`)).toEqual([ 'kiro-0 with-skills', 'kiro-1-without without-skills' ]);
        expect(JSON.parse(JSON.stringify(comparison)).unpaired).toHaveLength(2);
    });

    it('is JSON too, by agent', () => {
        const json = JSON.parse(JSON.stringify(Comparison.of(withSkills, withoutSkills)));

        expect(Object.keys(json.byAgent)).toEqual([ 'kiro', 'copilot' ]);
        expect(json.byAgent.kiro.correct.points).toBe(25);
    });
});

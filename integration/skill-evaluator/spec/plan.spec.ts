import { describe, expect, it } from 'vitest';

import { Planner, type Randomness } from '../src/plan.ts';
import { Plan } from '../src/results/schemas.ts';
import { problemsIn } from '../src/schemas/problems.ts';

/** Randomness that gives the IDs it's given, in turn, and shuffles by reversing */
function scripted(ids: string[]): Randomness {
    let next = 0;
    return {
        id: () => ids[next++ % ids.length],
        shuffled: items => [ ...items ].reverse(),
    };
}

describe('a plan', () => {

    const cases = [ 'greet-a-visitor', 'greet-a-guest' ];
    /** The runs of a plan, without their conditions */
    const runsOf = (scheduled: ReturnType<Planner['plan']>) => scheduled.map(({ run }) => run);

    it('has a run for every case, agent and repeat, once each', () => {
        const runs = new Planner(scripted([ 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8' ])).plan({ cases, agents: [ 'kiro', 'copilot' ], repeats: 2, conditions: [ 'with-skills' ] });

        expect(runsOf(runs).map(({ case: name, agent, repeat }) => `${ name } ${ agent } ${ repeat }`).sort()).toEqual([
            'greet-a-guest copilot 1', 'greet-a-guest copilot 2', 'greet-a-guest kiro 1', 'greet-a-guest kiro 2',
            'greet-a-visitor copilot 1', 'greet-a-visitor copilot 2', 'greet-a-visitor kiro 1', 'greet-a-visitor kiro 2',
        ]);
    });

    it('runs them in the order the randomness shuffles them into, numbered from 1', () => {
        const runs = new Planner(scripted([ 'a1', 'a2' ])).plan({ cases: [ 'greet-a-visitor' ], agents: [ 'kiro', 'copilot' ], repeats: 1, conditions: [ 'with-skills' ] });

        expect(runsOf(runs).map(({ agent, order }) => ({ agent, order }))).toEqual([ { agent: 'copilot', order: 1 }, { agent: 'kiro', order: 2 } ]);
    });

    it('gives every run an ID of its own, even when the randomness gives one twice', () => {
        const runs = new Planner(scripted([ 'a1', 'a1', 'a2' ])).plan({ cases: [ 'greet-a-visitor' ], agents: [ 'kiro', 'copilot' ], repeats: 1, conditions: [ 'with-skills' ] });

        expect(runsOf(runs).map(({ id }) => id)).toEqual([ 'a1', 'a2' ]);
    });

    it('is what plan.json holds', () => {
        const runs = new Planner(scripted([ 'a1', 'a2' ])).plan({ cases, agents: [ 'kiro' ], repeats: 1, conditions: [ 'with-skills' ] });

        expect(problemsIn(Plan, runsOf(runs), 'plan.json')).toEqual([]);
    });

    it('refuses to plan no runs, or a repeat that is not a whole number of 1 or more', () => {
        const planner = new Planner(scripted([ 'a1' ]));

        expect(() => planner.plan({ cases: [], agents: [ 'kiro' ], repeats: 1, conditions: [ 'with-skills' ] })).toThrow('nothing to run: no cases');
        expect(() => planner.plan({ cases, agents: [], repeats: 1, conditions: [ 'with-skills' ] })).toThrow('nothing to run: no agents');
        expect(() => planner.plan({ cases, agents: [ 'kiro' ], repeats: 0, conditions: [ 'with-skills' ] })).toThrow('repeats is 0, not a whole number, 1 or more');
        expect(() => planner.plan({ cases, agents: [ 'kiro' ], repeats: 1, conditions: [] })).toThrow('nothing to run: no conditions');
    });

    describe('of both conditions', () => {

        const both = new Planner(scripted([ 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8' ])).plan({ cases, agents: [ 'kiro' ], repeats: 2, conditions: [ 'with-skills', 'without-skills' ] });

        it('runs each case, agent and repeat in both, one straight after the other, so whatever changes over the evaluation falls on both alike', () => {
            expect(both.map(({ condition, run }) => `${ run.order } ${ run.case } ${ run.repeat } ${ condition }`)).toEqual([
                '1 greet-a-guest 2 with-skills', '2 greet-a-guest 2 without-skills',
                '3 greet-a-guest 1 without-skills', '4 greet-a-guest 1 with-skills',
                '5 greet-a-visitor 2 with-skills', '6 greet-a-visitor 2 without-skills',
                '7 greet-a-visitor 1 without-skills', '8 greet-a-visitor 1 with-skills',
            ]);
        });

        it('gives every run an ID of its own, across both conditions', () => {
            expect(new Set(both.map(({ run }) => run.id)).size).toBe(8);
        });
    });
});

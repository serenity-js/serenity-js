// What the run command runs: every case, by every agent, as many times as it's repeated, in each condition, in a random
// order, so that whatever changes over the evaluation, such as the time of day or the models' load, falls on every
// agent, case and condition alike. Each run gets a random ID, which names its directories.
import { randomBytes, randomInt } from 'node:crypto';

import type { Agent } from './agents/index.ts';
import type { PlannedRun } from './results/schemas.ts';
import type { ProjectName } from './work.ts';

/** A planned run, and the condition it runs in: with the skills the packages ship, or without them */
export interface ScheduledRun {
    readonly condition: ProjectName;
    readonly run: PlannedRun;
}

/** Where the plan's randomness comes from: the runs' IDs, and their order */
export interface Randomness {
    /** An ID for a run: a name, without a slash, and not . or .. */
    id(): string;
    /** `items`, in a random order */
    shuffled<T>(items: readonly T[]): T[];
}

/** Randomness from node:crypto: 8 hexadecimal digits for an ID, and a Fisher-Yates shuffle */
export const cryptoRandomness: Randomness = {
    id: () => randomBytes(4).toString('hex'),
    shuffled: <T>(items: readonly T[]): T[] => {
        const copy = [ ...items ];
        for (let index = copy.length - 1; index > 0; index--) {
            const other = randomInt(index + 1);
            [ copy[index], copy[other] ] = [ copy[other], copy[index] ];
        }
        return copy;
    },
};

export class Planner {

    private readonly randomness: Randomness;

    constructor(randomness: Randomness) {
        this.randomness = randomness;
    }

    /**
     * A run for every case, agent and repeat in each of `conditions`, numbered from 1, each with an ID of its own. The
     * cases, agents and repeats come in a random order, and each one runs in every condition, one straight after the
     * other, with the conditions taking turns to go first, so that whatever changes over the evaluation falls on each
     * condition alike, rather than on whichever ran later
     */
    plan({ cases, agents, repeats, conditions }: { cases: readonly string[], agents: readonly Agent[], repeats: number, conditions: readonly ProjectName[] }): ScheduledRun[] {
        if (cases.length === 0) {
            throw new Error('nothing to run: no cases');
        }
        if (agents.length === 0) {
            throw new Error('nothing to run: no agents');
        }
        if (conditions.length === 0) {
            throw new Error('nothing to run: no conditions');
        }
        if (! Number.isInteger(repeats) || repeats < 1) {
            throw new Error(`repeats is ${ repeats }, not a whole number, 1 or more`);
        }
        const units = cases.flatMap(name => agents.flatMap(agent => Array.from({ length: repeats }, (_, index) => ({ case: name, agent, repeat: index + 1 }))));
        const taken = new Set<string>();
        const idOf = (): string => {
            let id = this.randomness.id();
            while (taken.has(id)) {
                id = this.randomness.id();
            }
            taken.add(id);
            return id;
        };
        const turns = (index: number) => [ ...conditions.slice(index % conditions.length), ...conditions.slice(0, index % conditions.length) ];
        return this.randomness.shuffled(units)
            .flatMap((unit, index) => turns(index).map(condition => ({ condition, unit })))
            .map(({ condition, unit }, index) => ({ condition, run: { id: idOf(), ...unit, order: index + 1 } }));
    }
}

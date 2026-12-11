// The comparison of a run command's two conditions, the runs with the skills the packages ship and those without:
// each agent's correct runs and conventions in both, the difference in points, and what of the agent drifted between
// them, such as its model, which would make the difference the model's rather than the skills'.
import { type Agent, AGENTS } from '../agents/index.ts';
import type { ProjectName } from '../work.ts';
import type { RunRecord } from './schemas.ts';
import { points, type Share, shown, Summary } from './summary.ts';

/**
 * A share in both conditions, and the difference, with skills less without, in points, or null where either has no
 * run to count, whose 0/0 isn't 0%
 */
export interface Compared {
    readonly withSkills: Share;
    readonly withoutSkills: Share;
    readonly points: number | null;
}

export interface AgentComparison {
    readonly correct: Compared;
    readonly conventions: Compared;
    /** Whether the runs with skills loaded the skill files their cases need; without skills there's nothing to load */
    readonly loading: Share | undefined;
    /** What of the agent differs between the conditions, such as its models or its version, each in a line; none when nothing does */
    readonly drift: readonly string[];
}

/** A run of one condition whose case, agent and repeat didn't run in the other */
export interface UnpairedRun {
    readonly id: string;
    readonly agent: Agent;
    readonly case: string;
    readonly repeat: number;
    readonly condition: ProjectName;
}

/** What an agent with no run to count has to compare */
const NOTHING = { correct: { count: 0, of: 0 }, conventions: { count: 0, of: 0 }, loading: undefined } as const;

const compared = (withSkills: Share, withoutSkills: Share): Compared => ({
    withSkills, withoutSkills,
    points: withSkills.of === 0 || withoutSkills.of === 0 ? null : Math.round(points(withSkills) - points(withoutSkills)),
});

const signed = (value: number | null) => value === null ? 'n/a' : value > 0 ? `+${ value }` : `${ value }`;

/** What `of` gives each run, once each, sorted, joined: its models, or its agent's version */
const allOf = (records: readonly RunRecord[], of: (record: RunRecord) => readonly string[]) => [ ...new Set(records.flatMap(of)) ].sort().join(', ') || '(not reported)';

export class Comparison {

    /** The comparison of `withSkills`, the runs of the condition with skills, and `withoutSkills`, those without */
    static of(allWithSkills: readonly RunRecord[], allWithoutSkills: readonly RunRecord[]): Comparison {
        const ran = (records: readonly RunRecord[]) => new Set(records.map(record => record.agent));
        const inBoth = AGENTS.filter(agent => ran(allWithSkills).has(agent) && ran(allWithoutSkills).has(agent));
        const inOne = AGENTS.filter(agent => ! inBoth.includes(agent) && (ran(allWithSkills).has(agent) || ran(allWithoutSkills).has(agent)));
        // only the case, agent and repeat combinations that ran in both, so neither condition counts a run the other
        // didn't get, as when the evaluation stopped between the two; the rest of the agents' runs are listed apart
        const keyOf = (record: RunRecord) => JSON.stringify([ record.agent, record.case, record.repeat ]);
        const [ keysWith, keysWithout ] = [ new Set(allWithSkills.map(keyOf)), new Set(allWithoutSkills.map(keyOf)) ];
        const withSkills = allWithSkills.filter(record => keysWithout.has(keyOf(record)));
        const withoutSkills = allWithoutSkills.filter(record => keysWith.has(keyOf(record)));
        const unpaired = [
            ...allWithSkills.filter(record => ! keysWithout.has(keyOf(record))).map(record => ({ record, condition: 'with-skills' as const })),
            ...allWithoutSkills.filter(record => ! keysWith.has(keyOf(record))).map(record => ({ record, condition: 'without-skills' as const })),
        ].filter(({ record }) => inBoth.includes(record.agent))
            .map(({ record, condition }) => ({ id: record.id, agent: record.agent, case: record.case, repeat: record.repeat, condition }));
        const [ skilled, unskilled ] = [ Summary.of(withSkills), Summary.of(withoutSkills) ];
        const byAgent = new Map(inBoth.map(agent => {
            // an agent whose runs pair up nowhere has no run to count in either, rather than no comparison
            const [ withStats, withoutStats ] = [ skilled.byAgent.get(agent) ?? NOTHING, unskilled.byAgent.get(agent) ?? NOTHING ];
            const [ theirsWith, theirsWithout ] = [ withSkills.filter(record => record.agent === agent), withoutSkills.filter(record => record.agent === agent) ];
            const drift = [
                { what: 'models', of: (record: RunRecord) => record.trace?.models ?? [] },
                { what: 'versions', of: (record: RunRecord) => record.trace ? [ record.trace.agentVersion ] : [] },
            ].flatMap(({ what, of }) => {
                const [ inWith, inWithout ] = [ allOf(theirsWith, of), allOf(theirsWithout, of) ];
                return inWith === inWithout ? [] : [ `${ what }: ${ inWith } with skills, ${ inWithout } without` ];
            });
            return [ agent, {
                correct: compared(withStats.correct, withoutStats.correct),
                conventions: compared(withStats.conventions, withoutStats.conventions),
                loading: withStats.loading,
                drift,
            } ] as const;
        }));
        return new Comparison(byAgent, inOne, unpaired);
    }

    readonly byAgent: ReadonlyMap<Agent, AgentComparison>;
    /** The agents that ran in one condition only, which have nothing to compare */
    readonly inOneCondition: readonly Agent[];
    /** The runs of the agents in both conditions whose case, agent and repeat didn't run in the other, which aren't counted */
    readonly unpaired: readonly UnpairedRun[];

    private constructor(byAgent: ReadonlyMap<Agent, AgentComparison>, inOneCondition: readonly Agent[], unpaired: readonly UnpairedRun[]) {
        this.byAgent = byAgent;
        this.inOneCondition = inOneCondition;
        this.unpaired = unpaired;
    }

    toJSON(): object {
        return { byAgent: Object.fromEntries(this.byAgent), inOneCondition: this.inOneCondition, unpaired: this.unpaired };
    }

    toMarkdown(): string {
        const agents = [ ...this.byAgent ];
        const drifted = agents.filter(([ , { drift } ]) => drift.length > 0);
        return [
            '# With skills and without',
            '',
            '| Agent | Correct, with skills | Correct, without | Difference | Conventions, with skills | Conventions, without | Difference | Loaded the right skills |',
            '|---|---|---|---|---|---|---|---|',
            ...agents.map(([ agent, { correct, conventions, loading } ]) =>
                `| ${ agent } | ${ shown(correct.withSkills) } | ${ shown(correct.withoutSkills) } | ${ signed(correct.points) } | ${ shown(conventions.withSkills) } | ${ shown(conventions.withoutSkills) } | ${ signed(conventions.points) } | ${ shown(loading) } |`),
            '',
            'The differences are in points, with skills less without, and n/a where a condition has no run to count.',
            '',
            '## Drift',
            '',
            ...drifted.length === 0
                ? agents.length === 0 ? [] : [ 'Every agent answered with the same models, at the same versions, in the runs compared in both conditions.' ]
                : drifted.map(([ agent, { drift } ]) => `- **${ agent }**: ${ drift.join('; ') }. Its difference may be the model's, not the skills'.`),
            ...this.inOneCondition.length === 0 ? [] : [ '', ...this.inOneCondition.map(agent => `${ agent } ran in one condition only, so it has no comparison.`) ],
            ...this.unpaired.length === 0 ? [] : [
                '',
                '## Unpaired runs',
                '',
                "Runs whose case, agent and repeat didn't run in the other condition, as when the evaluation stopped between the two, which the comparison doesn't count:",
                '',
                ...this.unpaired.map(run => `- ${ run.id }: ${ run.agent } on ${ run.case }, repeat ${ run.repeat }, ${ run.condition === 'with-skills' ? 'with skills' : 'without skills' }`),
            ],
            '',
        ].join('\n');
    }
}

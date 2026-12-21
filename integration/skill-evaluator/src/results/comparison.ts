// The comparison of a run command's two conditions, the runs with the skills the packages ship and those without:
// each agent's correct runs and conventions in both, the difference in points, and what of the agent drifted between
// them, such as its model, which would make the difference the model's rather than the skills'. It ends with a verdict
// on each agent, and on all of them together: whether the skills did what they're for, which is a finding, not an error.
import { type Agent, AGENTS } from '../agents/index.ts';
import { exitedWithError } from '../outcome.ts';
import { AUTO } from '../runs.ts';
import type { ProjectName } from '../work.ts';
import { type CauseToLookInto, failuresToLookInto, failuresToLookIntoMarkdown } from './failures-to-look-into.ts';
import type { RunRecord, VerdictThresholds } from './schemas.ts';
import { isScored, points, type Share, shown, Summary } from './summary.ts';

/**
 * A share in both conditions, and the difference, with skills less without, in points, or null where either has no
 * run to count, whose 0/0 isn't 0%
 */
export interface Compared {
    readonly withSkills: Share;
    readonly withoutSkills: Share;
    readonly points: number | null;
}

export type VerdictOutcome = 'pass' | 'fail' | 'too small to decide';

/** A percentage as the verdict says it: to one decimal place, without a trailing .0 */
const percent = (value: number) => `${ Number(value.toFixed(1)) }`;

/** How far short of a threshold a share is, as the verdict says it: rounded up, so a share short of it never reads as 0 */
const short = (value: number) => `${ Math.ceil(value * 10 - EPSILON) / 10 }`;

/**
 * How much two percentages of whole numbers may differ by floating point alone: a share exactly at a threshold, such as
 * 10 of 300 against 25 of 300, 5 points apart, is at it, though 100 * 25 / 300 - 5 comes out below 100 * 10 / 300
 */
const EPSILON = 1e-9;

/** A share as the verdict says it: its percentage, `how` it was had, and its counts */
const said = (share: Share, how: string) => `${ percent(points(share)) }% ${ how } (${ share.count } of ${ share.of })`;

/** Whether the skills did what they're for, over some paired runs: each criterion they failed, and by how much */
export class ComparisonVerdict {

    /**
     * The verdict on `pairs` pairs of runs, with skills and without, whose shares are `compared`, by `thresholds`. What
     * `drifted` between the conditions, such as the models an agent answered with, each said as why the verdict can't
     * pass, keeps it from passing, since the difference may be the drift's rather than the skills'
     */
    static of(pairs: number, compared: { correct: Compared, conventions: Compared, loading: Share | undefined }, thresholds: VerdictThresholds, drifted: readonly string[] = []): ComparisonVerdict {
        if (pairs < thresholds.minPairs) {
            return new ComparisonVerdict('too small to decide', pairs, [], [ `${ pairs } ${ pairs === 1 ? 'pair' : 'pairs' } of runs, fewer than the ${ thresholds.minPairs } it needs`, ...drifted ]);
        }
        const { correct, conventions, loading } = compared;
        const failed: string[] = [];
        // loading is judged on the runs with skills whose case needs a skill file the packages ship, which may be few of the
        // pairs; too few to judge it on say nothing of whether the skills load, so they leave the verdict undecided, not failed
        const scored = loading?.of ?? 0;
        const undecided = scored < thresholds.minPairs
            ? [ `loading was scored in ${ scored } ${ scored === 1 ? 'run' : 'runs' } with skills, fewer than the ${ thresholds.minPairs } it needs, as the rest needed no skill file the packages ship, or couldn't be scored` ]
            : [];
        if (loading !== undefined && scored >= thresholds.minPairs && thresholds.minLoadingPercent - points(loading) > EPSILON) {
            failed.push(`loading passed in ${ loading.count } of the ${ loading.of } runs whose case needs a skill file the packages ship, ${ percent(points(loading)) }%, ${ short(thresholds.minLoadingPercent - points(loading)) } points below the ${ thresholds.minLoadingPercent }% it needs`);
        }
        if (correct.withSkills.count < correct.withoutSkills.count) {
            failed.push(`${ correct.withSkills.count } correct runs with skills, ${ correct.withoutSkills.count } without: ${ correct.withoutSkills.count - correct.withSkills.count } fewer`);
        }
        // where no rule applied without skills, there's nothing to compare with; where none applied with skills, but some
        // did without, the runs with skills followed none of the conventions those without did
        const { withSkills, withoutSkills } = conventions;
        if (withSkills.of === 0 && withoutSkills.of > 0) {
            failed.push(`no pattern rule applied to a run with skills, though they passed ${ said(withoutSkills, 'of the times they applied without') }`);
        }
        else if (withSkills.of > 0 && withoutSkills.of > 0) {
            const lower = points(withoutSkills) - points(withSkills);
            if (lower - thresholds.conventionsAllowancePoints > EPSILON) {
                failed.push(`the pattern rules passed ${ said(withSkills, 'of the times they applied with skills') }, ${ said(withoutSkills, 'without') }: ${ percent(lower) } points lower, ${ short(lower - thresholds.conventionsAllowancePoints) } more than the ${ thresholds.conventionsAllowancePoints } it allows`);
            }
        }
        if (failed.length > 0) {
            return new ComparisonVerdict('fail', pairs, failed, []);
        }
        const undecidedBy = [ ...undecided, ...drifted ];
        return undecidedBy.length > 0 ? new ComparisonVerdict('too small to decide', pairs, [], undecidedBy) : new ComparisonVerdict('pass', pairs, [], []);
    }

    readonly verdict: VerdictOutcome;
    /** The pairs of runs it's decided on: those whose runs were both scored */
    readonly pairs: number;
    /** Each criterion that failed, saying by how much; none unless the verdict is a fail */
    readonly failed: readonly string[];
    /** Why it's too small to decide: too few pairs of runs, too few scored on loading, or what drifted between the conditions; none otherwise */
    readonly undecided: readonly string[];

    private constructor(verdict: VerdictOutcome, pairs: number, failed: readonly string[], undecided: readonly string[]) {
        this.verdict = verdict;
        this.pairs = pairs;
        this.failed = failed;
        this.undecided = undecided;
    }

    toString(): string {
        return this.verdict;
    }

    toJSON(): object {
        return { verdict: this.verdict, pairs: this.pairs, failed: this.failed, undecided: this.undecided };
    }
}

export interface AgentComparison {
    /** The pairs of runs compared: of the same case, agent and repeat in both conditions */
    readonly pairs: number;
    readonly correct: Compared;
    readonly conventions: Compared;
    /** Whether the runs with skills loaded the skill files their cases need; without skills there's nothing to load */
    readonly loading: Share | undefined;
    /** What of the agent differs between the conditions, such as its models or its version, each in a line; none when nothing does */
    readonly drift: readonly string[];
    /**
     * For an agent on "auto", which chooses a model for each run, so that its mix of models is part of the agent rather
     * than drift: how many runs answered with each model, in each condition, most first; null for a pinned agent
     */
    readonly autoModels: { readonly withSkills: Readonly<Record<string, number>>, readonly withoutSkills: Readonly<Record<string, number>> } | null;
    readonly verdict: ComparisonVerdict;
}

/** A run of one condition whose case, agent and repeat didn't run in the other */
export interface UnpairedRun {
    readonly id: string;
    readonly agent: Agent;
    readonly case: string;
    readonly repeat: number;
    readonly condition: ProjectName;
}

/** What of an agent differs between the conditions, such as its models, and what it was in each */
interface Drifted {
    readonly what: string;
    readonly withSkills: string;
    readonly withoutSkills: string;
}

/** What a drifted value was in each condition */
const inEach = ({ withSkills, withoutSkills }: Drifted) => `${ withSkills } with skills, ${ withoutSkills } without`;

/**
 * Whether the run couldn't run, so that it says nothing of the condition, and nor does its pair in the other one, so
 * neither counts as a paired run. The evaluator's set-up stopped it, such as a credential its service rejected, or the
 * agent's sandbox refused its tests or type check. Or the agent failed before doing any work, as when it exited
 * without attempting a tool call, or crashed and left a stream that couldn't be read. An agent that crashed after doing
 * some work, or that the timeout stopped, did something to compare, and so did one whose every call failed, such as an
 * edit and failing tests in a single shell call: it attempted the work.
 */
const couldntRun = ({ outcome, trace, agentExitCode, timedOut }: RunRecord) => outcome === 'setup-failure' || outcome === 'sandbox-failure'
    || (outcome === 'agent-failure' && (trace === null ? exitedWithError({ exitCode: agentExitCode, timedOut }) !== undefined : trace.attemptedToolCalls === 0));

/** What drifted, as the comparison's drift says it */
const driftShown = (drifted: Drifted) => `${ drifted.what }: ${ inEach(drifted) }`;

/** How a verdict says what drifted, for `whose`, such as "its" or "copilot's" */
const driftSaid = (whose: string, drifted: Drifted) => `${ whose } ${ drifted.what } differ between the conditions: ${ inEach(drifted) }`;

/** What a run that reported no model is counted under, and drift says of runs none of which did */
const UNREPORTED = '(not reported)';

/**
 * How many of `records` answered with each model, most first, then by name: a run that reported several is counted for
 * each, and one that reported none, or whose stream couldn't be read, under UNREPORTED
 */
const modelCounts = (records: readonly RunRecord[]): Record<string, number> => {
    const counts = new Map<string, number>();
    const models = (record: RunRecord) => record.trace?.models.length ? new Set(record.trace.models) : [ UNREPORTED ];
    records.forEach(record => models(record).forEach(model => counts.set(model, (counts.get(model) ?? 0) + 1)));
    return Object.fromEntries([ ...counts ].sort(([ one, many ], [ other, more ]) => more - many || (one < other ? -1 : one > other ? 1 : 0)));
};

/** Models and how many runs answered with each, as the verdict says them: gpt-6-luna in 12 runs and mai-code-2-flash in 4 */
const countsSaid = (counts: Readonly<Record<string, number>>) => {
    const said = Object.entries(counts).map(([ model, runs ], index) => `${ model } in ${ runs }${ index === 0 ? ` ${ runs === 1 ? 'run' : 'runs' }` : '' }`);
    return said.length === 0 ? 'no runs' : said.length === 1 ? said[0] : `${ said.slice(0, -1).join(', ') } and ${ said.at(-1) }`;
};

/** A share of no runs */
const NONE: Share = { count: 0, of: 0 };

/** What an agent with no run to count has to compare */
const NOTHING = { correct: { count: 0, of: 0 }, conventions: { count: 0, of: 0 }, loading: undefined } as const;

/** The shares of several agents' runs, as one: their counts and their totals added up */
const added = (shares: ReadonlyArray<Share | undefined>): Share | undefined => {
    const counted = shares.filter((share): share is Share => share !== undefined);
    return counted.length === 0 ? undefined : { count: counted.reduce((total, share) => total + share.count, 0), of: counted.reduce((total, share) => total + share.of, 0) };
};

const compared = (withSkills: Share, withoutSkills: Share): Compared => ({
    withSkills, withoutSkills,
    points: withSkills.of === 0 || withoutSkills.of === 0 ? null : Math.round(points(withSkills) - points(withoutSkills)),
});

const signed = (value: number | null) => value === null ? 'n/a' : value > 0 ? `+${ value }` : `${ value }`;

/** What `of` gives each run, once each, sorted, joined: its models, or its agent's version */
const allOf = (records: readonly RunRecord[], of: (record: RunRecord) => readonly string[]) => [ ...new Set(records.flatMap(of)) ].sort().join(', ') || UNREPORTED;

export class Comparison {

    /**
     * The comparison of `withSkills`, the runs of the condition with skills, and `withoutSkills`, those without, with
     * the verdicts `thresholds` decide. An agent `pins` puts on "auto" chooses a model for each run, so its mix of
     * models isn't drift, though its version still is
     */
    static of(allWithSkills: readonly RunRecord[], allWithoutSkills: readonly RunRecord[], thresholds: VerdictThresholds, pins: Readonly<Partial<Record<Agent, string>>>): Comparison {
        const ran = (records: readonly RunRecord[]) => new Set(records.map(record => record.agent));
        const inBoth = AGENTS.filter(agent => ran(allWithSkills).has(agent) && ran(allWithoutSkills).has(agent));
        const inOne = AGENTS.filter(agent => ! inBoth.includes(agent) && (ran(allWithSkills).has(agent) || ran(allWithoutSkills).has(agent)));
        // only the case, agent and repeat combinations that ran in both, so neither condition counts a run the other
        // didn't get, as when the evaluation stopped between the two; the rest of the agents' runs are listed apart
        const keyOf = (record: RunRecord) => JSON.stringify([ record.agent, record.case, record.repeat ]);
        const [ keysWith, keysWithout ] = [ new Set(allWithSkills.map(keyOf)), new Set(allWithoutSkills.map(keyOf)) ];
        const pairedWith = allWithSkills.filter(record => keysWithout.has(keyOf(record)));
        const pairedWithout = allWithoutSkills.filter(record => keysWith.has(keyOf(record)));
        // a pair of which either run couldn't run isn't a pair: the run that did run has nothing to be compared with
        const unable = new Set([ ...pairedWith, ...pairedWithout ].filter(couldntRun).map(keyOf));
        const withSkills = pairedWith.filter(record => ! unable.has(keyOf(record)));
        const withoutSkills = pairedWithout.filter(record => ! unable.has(keyOf(record)));
        const couldntRunHere = [
            ...pairedWith.filter(record => unable.has(keyOf(record))).map(record => ({ record, condition: 'with-skills' as const })),
            ...pairedWithout.filter(record => unable.has(keyOf(record))).map(record => ({ record, condition: 'without-skills' as const })),
        ].filter(({ record }) => inBoth.includes(record.agent))
            .map(({ record, condition }) => ({ id: record.id, agent: record.agent, case: record.case, repeat: record.repeat, condition }));
        const unpaired = [
            ...allWithSkills.filter(record => ! keysWithout.has(keyOf(record))).map(record => ({ record, condition: 'with-skills' as const })),
            ...allWithoutSkills.filter(record => ! keysWith.has(keyOf(record))).map(record => ({ record, condition: 'without-skills' as const })),
        ].filter(({ record }) => inBoth.includes(record.agent))
            .map(({ record, condition }) => ({ id: record.id, agent: record.agent, case: record.case, repeat: record.repeat, condition }));
        const [ skilled, unskilled ] = [ Summary.of(withSkills), Summary.of(withoutSkills) ];
        // what drifted of each agent, for the verdict overall to say whose
        const driftedBy = new Map<Agent, Drifted[]>();
        const byAgent = new Map(inBoth.map(agent => {
            // an agent whose runs pair up nowhere has no run to count in either, rather than no comparison
            const [ withStats, withoutStats ] = [ skilled.byAgent.get(agent) ?? NOTHING, unskilled.byAgent.get(agent) ?? NOTHING ];
            const [ theirsWith, theirsWithout ] = [ withSkills.filter(record => record.agent === agent), withoutSkills.filter(record => record.agent === agent) ];
            const onAuto = pins[agent] === AUTO;
            const drifted: Drifted[] = [
                ...onAuto ? [] : [ { what: 'models', of: (record: RunRecord) => record.trace?.models ?? [] } ],
                { what: 'versions', of: (record: RunRecord) => record.trace ? [ record.trace.agentVersion ] : [] },
            ].flatMap(({ what, of }) => {
                const [ inWith, inWithout ] = [ allOf(theirsWith, of), allOf(theirsWithout, of) ];
                return inWith === inWithout ? [] : [ { what, withSkills: inWith, withoutSkills: inWithout } ];
            });
            driftedBy.set(agent, drifted);
            const drift = drifted.map(driftShown);
            const shares = {
                correct: compared(withStats.correct, withoutStats.correct),
                conventions: compared(withStats.conventions, withoutStats.conventions),
                loading: withStats.loading,
            };
            // a pair counts towards the minimum only where both its runs were scored, as the shares the verdict compares are
            const scoredPairs = theirsWith.filter(record => isScored(record) && isScored(theirsWithout.find(other => keyOf(other) === keyOf(record))!)).length;
            const verdict = ComparisonVerdict.of(scoredPairs, shares, thresholds, drifted.map(each => driftSaid('its', each)));
            const autoModels = onAuto ? { withSkills: modelCounts(theirsWith), withoutSkills: modelCounts(theirsWithout) } : null;
            return [ agent, { pairs: theirsWith.length, ...shares, drift, autoModels, verdict } ] as const;
        }));
        const agents = [ ...byAgent.values() ];
        const overall = ComparisonVerdict.of(agents.reduce((total, { verdict }) => total + verdict.pairs, 0), {
            correct: compared(added(agents.map(({ correct }) => correct.withSkills)) ?? NONE, added(agents.map(({ correct }) => correct.withoutSkills)) ?? NONE),
            conventions: compared(added(agents.map(({ conventions }) => conventions.withSkills)) ?? NONE, added(agents.map(({ conventions }) => conventions.withoutSkills)) ?? NONE),
            loading: added(agents.map(({ loading }) => loading)),
        }, thresholds, [ ...driftedBy ].flatMap(([ agent, drifted ]) => drifted.map(each => driftSaid(`${ agent }'s`, each))));
        // every run of either condition, paired or not: what the set-up and the sandbox did to a run is worth looking into
        // whether or not the comparison counts it
        const lookInto = failuresToLookInto([
            ...allWithSkills.map(record => ({ record, condition: 'with-skills' as const })),
            ...allWithoutSkills.map(record => ({ record, condition: 'without-skills' as const })),
        ]);
        return new Comparison(byAgent, inOne, unpaired, couldntRunHere, lookInto, overall, thresholds);
    }

    readonly byAgent: ReadonlyMap<Agent, AgentComparison>;
    /** The agents that ran in one condition only, which have nothing to compare */
    readonly inOneCondition: readonly Agent[];
    /** The runs of the agents in both conditions whose case, agent and repeat didn't run in the other, which aren't counted */
    readonly unpaired: readonly UnpairedRun[];
    /** The runs of the agents in both conditions that couldn't run, and those of their pairs that did, which aren't counted either */
    readonly couldntRun: readonly UnpairedRun[];
    /** The runs of either condition that the evaluator's set-up or the agent's sandbox stopped, or whose sandbox refused commands or blocked requests, by cause, which aren't ignored */
    readonly failuresToLookInto: readonly CauseToLookInto[];
    /** The verdict on every agent's paired runs together */
    readonly overall: ComparisonVerdict;
    readonly thresholds: VerdictThresholds;

    private constructor(byAgent: ReadonlyMap<Agent, AgentComparison>, inOneCondition: readonly Agent[], unpaired: readonly UnpairedRun[], couldntRun: readonly UnpairedRun[], failuresToLookInto: readonly CauseToLookInto[], overall: ComparisonVerdict, thresholds: VerdictThresholds) {
        this.byAgent = byAgent;
        this.inOneCondition = inOneCondition;
        this.unpaired = unpaired;
        this.couldntRun = couldntRun;
        this.failuresToLookInto = failuresToLookInto;
        this.overall = overall;
        this.thresholds = thresholds;
    }

    toJSON(): object {
        return { byAgent: Object.fromEntries(this.byAgent), inOneCondition: this.inOneCondition, unpaired: this.unpaired, couldntRun: this.couldntRun, failuresToLookInto: this.failuresToLookInto, overall: this.overall, thresholds: this.thresholds };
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
                ? agents.length === 0 ? [] : [ agents.some(([ , { autoModels } ]) => autoModels !== null)
                    ? 'No agent drifted: every agent answered at the same versions, and each pinned agent with the same models, in the runs compared in both conditions.'
                    : 'Every agent answered with the same models, at the same versions, in the runs compared in both conditions.' ]
                : drifted.map(([ agent, { drift } ]) => `- **${ agent }**: ${ drift.join('; ') }. Its difference may be the drift's, not the skills'.`),
            ...this.inOneCondition.length === 0 ? [] : [ '', ...this.inOneCondition.map(agent => `${ agent } ran in one condition only, so it has no comparison.`) ],
            ...this.unpaired.length === 0 ? [] : [
                '',
                '## Unpaired runs',
                '',
                "Runs whose case, agent and repeat didn't run in the other condition, as when the evaluation stopped between the two, which the comparison doesn't count:",
                '',
                ...this.unpaired.map(run => `- ${ run.id }: ${ run.agent } on ${ run.case }, repeat ${ run.repeat }, ${ run.condition === 'with-skills' ? 'with skills' : 'without skills' }`),
            ],
            ...this.couldntRun.length === 0 ? [] : [
                '',
                '## Runs that could not run',
                '',
                "Runs that couldn't run, as when the agent's service rejected its credential, its sandbox refused its tests, or it made no tool call, and those of their pairs that did run, which the comparison doesn't count:",
                '',
                ...this.couldntRun.map(run => `- ${ run.id }: ${ run.agent } on ${ run.case }, repeat ${ run.repeat }, ${ run.condition === 'with-skills' ? 'with skills' : 'without skills' }`),
            ],
            '',
            ...failuresToLookIntoMarkdown(this.failuresToLookInto),
            '',
            ...this.verdictMarkdown(),
            '',
        ].join('\n');
    }

    private verdictMarkdown(): string[] {
        const verdicts = [ ...[ ...this.byAgent ].map(([ agent, { verdict } ]) => [ agent, verdict ] as const), [ 'overall', this.overall ] as const ];
        const failures = verdicts.filter(([ , verdict ]) => verdict.failed.length > 0);
        const undecided = verdicts.filter(([ , verdict ]) => verdict.undecided.length > 0);
        const onAuto = [ ...this.byAgent ].flatMap(([ agent, { autoModels } ]) => autoModels === null ? [] : [ [ agent, autoModels ] as const ]);
        const { minPairs, minLoadingPercent, conventionsAllowancePoints } = this.thresholds;
        return [
            '## Verdict',
            '',
            '| | Paired runs | Verdict |',
            '|---|---|---|',
            ...verdicts.map(([ who, verdict ]) => `| ${ who } | ${ verdict.pairs } | ${ verdict } |`),
            '',
            ...failures.length === 0 && undecided.length === 0 && onAuto.length === 0 ? [] : [
                ...failures.map(([ who, verdict ]) => `- **${ who }** fails: ${ verdict.failed.join('; ') }.`),
                ...undecided.map(([ who, verdict ]) => `- **${ who }** is too small to decide: ${ verdict.undecided.join('; ') }.`),
                ...onAuto.map(([ agent, models ]) => `- **${ agent }** is on auto, whose mix of models is part of the agent: with skills, ${ countsSaid(models.withSkills) }; without, ${ countsSaid(models.withoutSkills) }.`),
                '',
            ],
            `Each passes with at least ${ minPairs } pairs of runs, of the same case, agent and repeat in both conditions, the same version of each agent in both, and the same models of each pinned one, when at least ${ minPairs } of its runs with skills were scored on loading the skill files their cases need that the packages ship, and they load them in at least ${ minLoadingPercent }% of them, are correct no less often than without, and pass the pattern rules that apply no more than ${ conventionsAllowancePoints } points less often than without. The verdict is a finding, so run's exit code doesn't depend on it.`,
        ];
    }
}

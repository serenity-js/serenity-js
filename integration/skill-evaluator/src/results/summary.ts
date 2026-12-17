// The summary of one results directory, one condition: the statistics of each agent's runs.
import { type Agent, AGENTS } from '../agents/index.ts';
import type { RunRecord } from './schemas.ts';

export interface Share {
    count: number;
    of: number;
}

export interface Stats {
    runs: number;
    /** Of the runs that didn't fail to reach the scenarios' APIs, or fail because the agent did */
    correct: Share;
    networkFailures: number;
    /** Runs whose agent errored or made no tool calls, or left a stream that couldn't be read after an error or a timeout */
    agentFailures: number;
    /** Runs whose diff changed nothing in the project, which are never correct, whatever its tsc and npm test say */
    noChanges: number;
    timeouts: number;
    /** Runs whose stream didn't say which model they used */
    modelUnreported: number;
    conventions: Share;
    conventionsOfCorrect: Share;
    /** `undefined` where the packages shipped no skills, so there was nothing to load */
    loading: Share | undefined;
    /** `undefined` when none of the runs' streams report tokens, as with Kiro's */
    meanTokens: number | undefined;
    /** `undefined` when any of the runs has no credits, as with an agent that doesn't report them */
    totalCredits: number | undefined;
    meanDurationMs: number;
    /** `undefined` when any of the runs has no cost, as with an agent that doesn't report one */
    totalCostUsd: number | undefined;
    /** Runs that sent their tests to another host than the local API server, which the sandbox blocked */
    testsSentElsewhere: number;
    /** Runs of a case that needs no skill file that read one, which isn't wrong, and which their loading leaves out */
    readSkillsNotNeeded: number;
    /** The runs by the models each reports, joined with " + " when a run used more than one, and '' for none */
    byModel: Record<string, { runs: number, correct: Share }>;
}

/** What the statistics read of a run: its record, and how many of the rules that apply to it it passed */
interface Scored {
    readonly record: RunRecord;
    readonly conventions: { passed: number, applicable: number };
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const mean = (values: number[]) => values.length > 0 ? sum(values) / values.length : 0;

/** A run says something about its condition unless the APIs were down, or the agent didn't do the work */
const saysSomething = ({ record }: Scored) => record.outcome !== 'network-failure' && record.outcome !== 'agent-failure';

/**
 * Whether a run read skill files though its case needs none: the packages ship every file it needs, since it needs
 * none, and it read some, as its stream says
 */
const readSkillsNotNeeded = (record: RunRecord) => record.trace !== null
    && record.loading.needed.length === 0 && record.loading.unshipped.length === 0 && record.loading.read.length > 0;

const mixOf = ({ record }: Scored) => [ ...record.trace?.models ?? [] ].sort().join(' + ');

function conventionsOf(runs: Scored[]): Share {
    return { count: sum(runs.map(run => run.conventions.passed)), of: sum(runs.map(run => run.conventions.applicable)) };
}

function statsOf(runs: Scored[]): Stats {
    // an agent that failed didn't do the work, so its code and the skills it loaded say nothing about the condition
    const worked = runs.filter(({ record }) => record.outcome !== 'agent-failure');
    const loaded = worked.filter(({ record }) => record.loading.verdict !== 'n/a');
    const scored = runs.filter(saysSomething);
    const correct = runs.filter(({ record }) => record.outcome === 'correct');
    const withTokens = runs.flatMap(({ record }) => record.usage.tokens ? [ record.usage.tokens ] : []);
    const credits = runs.map(({ record }) => record.usage.credits);
    const costs = runs.map(({ record }) => record.usage.costUsd);
    return {
        runs: runs.length,
        correct: { count: correct.length, of: scored.length },
        networkFailures: runs.filter(({ record }) => record.outcome === 'network-failure').length,
        agentFailures: runs.filter(({ record }) => record.outcome === 'agent-failure').length,
        noChanges: runs.filter(({ record }) => record.outcome === 'no-change').length,
        timeouts: runs.filter(({ record }) => record.timedOut).length,
        // a run without a trace, whose stream couldn't be read, reported no model either
        modelUnreported: runs.filter(({ record }) => record.trace?.modelUnreported ?? true).length,
        conventions: conventionsOf(worked),
        conventionsOfCorrect: conventionsOf(correct),
        loading: loaded.length > 0 ? { count: loaded.filter(({ record }) => record.loading.verdict === 'pass').length, of: loaded.length } : undefined,
        meanTokens: withTokens.length > 0 ? mean(withTokens.map(tokens => tokens.input + tokens.cacheRead + tokens.cacheWrite + tokens.output)) : undefined,
        totalCredits: credits.every(value => value !== null) ? sum(credits as number[]) : undefined,
        meanDurationMs: mean(runs.map(({ record }) => record.durationMs)),
        totalCostUsd: costs.every(value => value !== null) ? sum(costs as number[]) : undefined,
        testsSentElsewhere: runs.filter(({ record }) => record.environment.testsSentTo.length > 0).length,
        readSkillsNotNeeded: runs.filter(({ record }) => readSkillsNotNeeded(record)).length,
        byModel: Object.fromEntries([ ...new Set(runs.map(mixOf)) ].sort().map(model => {
            const theirs = runs.filter(run => mixOf(run) === model);
            const counted = theirs.filter(saysSomething);
            return [ model, { runs: theirs.length, correct: { count: counted.filter(({ record }) => record.outcome === 'correct').length, of: counted.length } } ];
        })),
    };
}

export const points = (share: Share | undefined) => share && share.of > 0 ? 100 * share.count / share.of : 0;
export const shown = (value: Share | undefined) => value ? `${ value.count }/${ value.of } (${ Math.round(points(value)) }%)` : 'n/a';

/** The statistics of one condition's runs, by agent */
export class Summary {

    /** The summary of `records`, the runs of one results directory, as their schema reads them: one verdict per rule */
    static of(records: readonly RunRecord[]): Summary {
        const scored = records.map(record => ({
            record,
            conventions: {
                passed: record.verdicts.filter(({ verdict }) => verdict === 'pass').length,
                applicable: record.verdicts.filter(({ verdict }) => verdict !== 'n/a').length,
            },
        }));
        const byAgent = new Map(AGENTS.flatMap(agent => {
            const theirs = scored.filter(({ record }) => record.agent === agent);
            return theirs.length > 0 ? [ [ agent, statsOf(theirs) ] as const ] : [];
        }));
        return new Summary(records.length, byAgent);
    }

    readonly runs: number;
    readonly byAgent: ReadonlyMap<Agent, Stats>;

    private constructor(runs: number, byAgent: ReadonlyMap<Agent, Stats>) {
        this.runs = runs;
        this.byAgent = byAgent;
    }

    toJSON(): object {
        return { runs: this.runs, byAgent: Object.fromEntries(this.byAgent) };
    }

    toMarkdown(): string {
        const agents = [ ...this.byAgent ];
        return [
            '# Results',
            '',
            '| Agent | Runs | Correct | Network failures | Agent failures | No change | Timeouts | Model unreported | Conventions | Conventions, correct runs | Loaded the right skills | Mean tokens | Mean time | Credits | Cost |',
            '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|',
            ...agents.map(([ agent, stats ]) =>
                `| ${ agent } | ${ stats.runs } | ${ shown(stats.correct) } | ${ stats.networkFailures } | ${ stats.agentFailures } | ${ stats.noChanges } | ${ stats.timeouts } | ${ stats.modelUnreported } | ${ shown(stats.conventions) } | ${ shown(stats.conventionsOfCorrect) } | ${ shown(stats.loading) } | ${ stats.meanTokens === undefined ? 'n/a' : Math.round(stats.meanTokens) } | ${ Math.round(stats.meanDurationMs / 1000) } s | ${ stats.totalCredits === undefined ? 'n/a' : stats.totalCredits.toFixed(2) } | ${ stats.totalCostUsd === undefined ? 'n/a' : `$${ stats.totalCostUsd.toFixed(2) }` } |`),
            '',
            '## Models',
            '',
            'The models each run reports. With a pin, every run reports the pinned model; with "auto", whichever the agent picked, and a run that used several is listed under the mix, joined with +.',
            '',
            '| Agent | Model | Runs | Correct |',
            '|---|---|---|---|',
            ...agents.flatMap(([ agent, stats ]) => Object.entries(stats.byModel).map(([ model, { runs, correct } ]) => `| ${ agent } | ${ model || '(not reported)' } | ${ runs } | ${ shown(correct) } |`)),
            '',
            '## Tests and skills',
            '',
            "Runs that sent their tests to another host than the local API server, which the sandbox blocked, as it should, and runs of a case that needs no skill file that read one, which isn't wrong: neither counts against the run.",
            '',
            '| Agent | Tests sent elsewhere | Read skills not needed |',
            '|---|---|---|',
            ...agents.map(([ agent, stats ]) => `| ${ agent } | ${ stats.testsSentElsewhere } | ${ stats.readSkillsNotNeeded } |`),
            '',
            "Runs whose `npm test` couldn't reach the scenarios' APIs are left out of the correctness rate, and counted under network failures; so are runs whose agent errored or made no tool calls, or left a stream that couldn't be read after an error or a timeout, counted under agent failures.",
            '',
            `${ this.runs } ${ this.runs === 1 ? 'run' : 'runs' }.`,
            '',
        ].join('\n');
    }
}

// The failures to look into, by cause: the runs the evaluator's set-up or the agent's sandbox stopped, which the
// comparison leaves out, and the runs that were scored though their sandbox refused commands or blocked requests. They
// aren't ignored: read after every measurement, they say whether the sandbox, the projects or the way runs are set up
// need to change.
import type { Agent } from '../agents/index.ts';
import { type Cause, CAUSES, CAUSES_SAID } from '../failures.ts';
import type { Outcome } from '../outcome.ts';
import type { ProjectName } from '../work.ts';
import type { RunRecord } from './schemas.ts';

/** What says a run belongs to its cause: the file of the run's directory, and the line, command or host in it */
export interface Evidence {
    readonly file: string;
    readonly text: string;
}

/** A run that belongs to a cause, with what says so of it */
export interface RunToLookInto {
    readonly id: string;
    readonly agent: Agent;
    readonly case: string;
    readonly repeat: number;
    readonly condition: ProjectName;
    /** What came of the run: the failure that left it out, or how it was scored */
    readonly outcome: Outcome;
    readonly evidence: readonly Evidence[];
}

/** The runs a cause affected, and how many */
export interface CauseToLookInto {
    readonly cause: Cause;
    readonly said: string;
    readonly count: number;
    readonly runs: readonly RunToLookInto[];
}

/** How many pieces of evidence of one cause, in one run, the markdown names; the results JSON has them all */
const SAID_EVIDENCE = 3;

/**
 * The runs of both conditions that belong to each cause, in the order of CAUSES, leaving out the causes none belong to:
 * every run whose findings name it, scored or not, with the findings of that cause as its evidence. A run of two causes
 * is listed under both, so the counts add up to more than the runs.
 */
export function failuresToLookInto(runs: ReadonlyArray<{ record: RunRecord, condition: ProjectName }>): CauseToLookInto[] {
    return CAUSES.flatMap(cause => {
        const theirs = runs.flatMap(({ record, condition }) => {
            const evidence = record.findings.filter(finding => finding.cause === cause).map(({ file, evidence: text }) => ({ file, text }));
            return evidence.length === 0 ? [] : [ { id: record.id, agent: record.agent, case: record.case, repeat: record.repeat, condition, outcome: record.outcome, evidence } ];
        });
        return theirs.length === 0 ? [] : [ { cause, said: CAUSES_SAID[cause], count: theirs.length, runs: theirs } ];
    });
}

const CONDITIONS_SAID: Record<ProjectName, string> = { 'with-skills': 'with skills', 'without-skills': 'without skills' };

/** What came of a run, as the section says it: left out, or scored */
const outcomeSaid = (outcome: Outcome) => outcome.endsWith('-failure') ? `${ outcome }, left out` : `scored ${ outcome }`;

/** `text` as a code span, with a fence longer than any run of backticks in it, so that what the agent wrote renders as text */
function codeSpan(text: string): string {
    const longest = Math.max(0, ...[ ...text.matchAll(/`+/g) ].map(([ ticks ]) => ticks.length));
    const fence = '`'.repeat(longest + 1);
    return longest === 0 ? `${ fence }${ text }${ fence }` : `${ fence } ${ text } ${ fence }`;
}

/** The section "Failures to look into", as the comparison's markdown has it */
export function failuresToLookIntoMarkdown(causes: readonly CauseToLookInto[]): string[] {
    return [
        '## Failures to look into',
        '',
        causes.length === 0
            ? "No run was stopped by the evaluator's set-up or the agent's sandbox, and none had commands refused or requests blocked by it."
            : "Runs that the evaluator's set-up or the agent's sandbox stopped, which the comparison leaves out, and runs that were scored though their sandbox refused commands or blocked requests, by cause. Read it after every measurement, to decide whether the sandbox, the projects or the way runs are set up need to change.",
        ...causes.flatMap(({ said, count, runs }) => [
            '',
            `### ${ said[0].toUpperCase() }${ said.slice(1) }: ${ count } ${ count === 1 ? 'run' : 'runs' }`,
            '',
            ...runs.flatMap(run => {
                const more = run.evidence.length - SAID_EVIDENCE;
                return [
                    `- ${ run.id }: ${ run.agent } on ${ run.case }, repeat ${ run.repeat }, ${ CONDITIONS_SAID[run.condition] }, ${ outcomeSaid(run.outcome) }`,
                    ...run.evidence.slice(0, SAID_EVIDENCE).map(({ file, text }) => `  - \`${ file }\`: ${ codeSpan(text) }`),
                    ...more > 0 ? [ `  - and ${ more } more in the results JSON` ] : [],
                ];
            }),
        ]),
    ];
}

/** What a run's log says of the section: how many runs are in it, by cause, or undefined when there are none */
export function failuresToLookIntoSaid(causes: readonly CauseToLookInto[]): string | undefined {
    return causes.length === 0 ? undefined : causes.map(({ said, count }) => `${ said }: ${ count }`).join('; ');
}

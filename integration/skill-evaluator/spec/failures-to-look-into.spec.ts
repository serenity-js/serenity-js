import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { adapterOf } from '../src/agents/index.ts';
import { type Finding, findingsOf } from '../src/failures.ts';
import { Comparison } from '../src/results/comparison.ts';
import { failuresToLookIntoSaid } from '../src/results/failures-to-look-into.ts';
import type { RunRecord } from '../src/results/schemas.ts';
import { runs } from './records.ts';

const THRESHOLDS = { minPairs: 10, minLoadingPercent: 80, conventionsAllowancePoints: 5 };
const PINNED = { kiro: 'claude-sonnet-5.5', copilot: 'gpt-6-luna' };
const compare = (withSkills: RunRecord[], withoutSkills: RunRecord[]) => Comparison.of(withSkills, withoutSkills, THRESHOLDS, PINNED);

const fixture = (name: string) => readFileSync(join(import.meta.dirname, 'fixtures', name), 'utf8');

/** `record`, with what its files say went wrong around it, and the outcome that came of it, if one did */
const found = (record: RunRecord, findings: Finding[], outcome: RunRecord['outcome'] = record.outcome): RunRecord => ({ ...record, outcome, failure: outcome.endsWith('-failure') ? `a ${ outcome }` : null, findings });

const rejected: Finding = { cause: 'credential-rejected', evidence: 'Failed to fetch PAT user login (401): GitHub returned: Bad credentials', file: 'agent.log' };

describe('the failures to look into, in the comparison', () => {

    const [ kiro0, kiro1, kiro2, kiro3 ] = runs('kiro', { correct: 4, of: 4 });
    const [ copilot0 ] = runs('copilot', { correct: 1, of: 1 });
    const withoutSkills = [ ...runs('kiro', { correct: 4, of: 4, skills: false }), ...runs('copilot', { correct: 1, of: 1, skills: false }) ];

    it('says there are none, when no run was stopped by the set-up or the sandbox, or had anything refused or blocked', () => {
        const comparison = compare([ kiro0, copilot0 ], withoutSkills);

        expect(comparison.failuresToLookInto).toEqual([]);
        expect(comparison.toMarkdown()).toContain("## Failures to look into\n\nNo run was stopped by the evaluator's set-up or the agent's sandbox, and none had commands refused or requests blocked by it.");
        expect(failuresToLookIntoSaid(comparison.failuresToLookInto)).toBeUndefined();
    });

    it("lists a run the set-up stopped, with its agent, case, the cause and the line of agent.log that says so, as a recorded Copilot run's credential was rejected", () => {
        const [ line ] = findingsOf({
            exitCode: 1, timedOut: false, agentLog: fixture('copilot-cli.rejected-credential.agent.txt'), test: { exitCode: 0, log: '', requests: 0 }, port: 4170,
            sandboxDenials: [], pointedElsewhere: [], testsSentTo: [], localServerUnreachable: undefined, credentials: [],
        });
        const comparison = compare([ found(copilot0, [ line ], 'setup-failure') ], withoutSkills);

        expect(comparison.failuresToLookInto).toEqual([ {
            cause: 'credential-rejected', said: "the agent's service rejected its credential", count: 1,
            runs: [ { id: 'copilot-0', agent: 'copilot', case: 'case-0', repeat: 1, condition: 'with-skills', outcome: 'setup-failure', evidence: [ { file: 'agent.log', text: rejected.evidence } ] } ],
        } ]);
        expect(comparison.toMarkdown()).toContain([
            '## Failures to look into',
            '',
            "Runs that the evaluator's set-up or the agent's sandbox stopped, which the comparison leaves out, and runs that were scored though their sandbox refused commands or blocked requests, by cause. Read it after every measurement, to decide whether the sandbox, the projects or the way runs are set up need to change.",
            '',
            "### The agent's service rejected its credential: 1 run",
            '',
            '- copilot-0: copilot on case-0, repeat 1, with skills, setup-failure, left out',
            '  - `agent.log`: `Failed to fetch PAT user login (401): GitHub returned: Bad credentials`',
        ].join('\n'));
    });

    it('lists a run that was scored though its sandbox refused commands, with the refused command, as a recorded Kiro run that wrote a mock server to /tmp was', () => {
        const sandboxDenials = adapterOf('kiro').sandboxDenials(fixture('kiro-v3.mock-server-in-tmp.jsonl'), [ '/work/runs/c967713b' ]);
        const comparison = compare([ found(kiro0, findingsOf({
            exitCode: 0, timedOut: false, agentLog: '', test: { exitCode: 0, log: '', requests: 0 }, port: 4170,
            sandboxDenials, pointedElsewhere: [], testsSentTo: [], localServerUnreachable: undefined, credentials: [],
        })) ], withoutSkills);

        expect(comparison.failuresToLookInto).toHaveLength(1);
        expect(comparison.failuresToLookInto[0]).toMatchObject({ cause: 'commands-refused', count: 1, runs: [ { id: 'kiro-0', outcome: 'correct', condition: 'with-skills' } ] });
        expect(comparison.toMarkdown()).toContain("### The sandbox refused the agent's other commands: 1 run");
        expect(comparison.toMarkdown()).toContain([
            '- kiro-0: kiro on case-0, repeat 1, with skills, scored correct',
            '  - `shell.json`: `zsh:1: operation not permitted: timeout (in: BASE_API_URL=http://api.mathjs.org/v4/ timeout 50 npx mocha 2>&1 | grep -v "trust settings" | tail -25)`',
            "  - `shell.json`: `zsh:1: operation not permitted: /tmp/mock.js (in: cat > /tmp/mock.js <<'E')`",
        ].join('\n'));
    });

    it('groups the runs by cause, with counts, in the order the causes are listed in, whichever condition or agent they are in', () => {
        const refused: Finding = { cause: 'tests-refused', evidence: 'Error: Cannot read package config /x/package.json: operation not permitted. (in: npm test)', file: 'shell.json' };
        const blocked: Finding = { cause: 'requests-blocked', evidence: 'api.mathjs.org', file: 'shell.json' };
        const without = runs('kiro', { correct: 4, of: 4, skills: false });
        const comparison = compare(
            [ found(kiro0, [ blocked ]), found(kiro1, [ refused ], 'sandbox-failure'), found(kiro2, [ refused ], 'sandbox-failure'), found(copilot0, [ rejected ], 'setup-failure'), kiro3 ],
            [ ...without.slice(0, 3), found(without[3], [ blocked ]), ...runs('copilot', { correct: 1, of: 1, skills: false }) ],
        );

        expect(comparison.failuresToLookInto.map(({ cause, count }) => [ cause, count ])).toEqual([ [ 'credential-rejected', 1 ], [ 'tests-refused', 2 ], [ 'requests-blocked', 2 ] ]);
        expect(comparison.failuresToLookInto[2].runs.map(({ id, condition }) => `${ id } ${ condition }`)).toEqual([ 'kiro-0 with-skills', 'kiro-3 without-skills' ]);
        expect(failuresToLookIntoSaid(comparison.failuresToLookInto)).toBe("the agent's service rejected its credential: 1; the sandbox refused the agent's tests or type check: 2; the sandbox blocked the tests' requests to hosts other than the local API server: 2");
        const markdown = comparison.toMarkdown();
        expect(markdown).toContain("### The sandbox refused the agent's tests or type check: 2 runs");
        expect(markdown.indexOf("### The agent's service rejected its credential")).toBeLessThan(markdown.indexOf("### The sandbox refused the agent's tests"));
        expect(markdown.indexOf('## Failures to look into')).toBeLessThan(markdown.indexOf('## Verdict'));
    });

    it('lists a run once under each cause it has, with the evidence of that cause only', () => {
        const refused: Finding = { cause: 'commands-refused', evidence: 'zsh:1: operation not permitted: /tmp/x (in: touch /tmp/x)', file: 'shell.json' };
        const blocked: Finding = { cause: 'requests-blocked', evidence: 'api.mathjs.org', file: 'shell.json' };
        const comparison = compare([ found(kiro0, [ refused, blocked ]) ], withoutSkills);

        expect(comparison.failuresToLookInto.map(({ cause, runs: theirs }) => [ cause, theirs.map(({ evidence }) => evidence) ])).toEqual([
            [ 'commands-refused', [ [ { file: 'shell.json', text: refused.evidence } ] ] ],
            [ 'requests-blocked', [ [ { file: 'shell.json', text: 'api.mathjs.org' } ] ] ],
        ]);
    });

    it("lists the runs the comparison doesn't count, as those of an agent that ran in one condition only, or without a pair, which are worth looking into too", () => {
        const comparison = compare([ found(kiro0, [ rejected ], 'setup-failure'), found(copilot0, [ rejected ], 'setup-failure') ], runs('kiro', { correct: 4, of: 2, skills: false }));

        expect(comparison.failuresToLookInto[0].runs.map(({ id }) => id)).toEqual([ 'kiro-0', 'copilot-0' ]);
    });

    it('names only the first three pieces of evidence of a run in the markdown, and says where the rest are, while the JSON has them all', () => {
        const evidence = [ 1, 2, 3, 4, 5 ].map((n): Finding => ({ cause: 'commands-refused', evidence: `zsh:1: operation not permitted: /tmp/${ n }`, file: 'shell.json' }));
        const comparison = compare([ found(kiro0, evidence) ], withoutSkills);
        const markdown = comparison.toMarkdown();

        expect(markdown).toContain('  - `shell.json`: `zsh:1: operation not permitted: /tmp/3`\n  - and 2 more in the results JSON');
        expect(markdown).not.toContain('/tmp/4');
        expect(JSON.parse(JSON.stringify(comparison)).failuresToLookInto[0].runs[0].evidence).toHaveLength(5);
    });

    it('shows the evidence as code, so that what the agent wrote in a file renders as text, not as markdown or HTML, however many backticks it has', () => {
        const hostile: Finding = { cause: 'credential-rejected', evidence: 'x `` ![a](http://e/x.png) <img src=x> @org/team | y', file: 'agent.log' };
        const markdown = compare([ found(copilot0, [ hostile ], 'setup-failure') ], withoutSkills).toMarkdown();

        expect(markdown).toContain('  - `agent.log`: ``` x `` ![a](http://e/x.png) <img src=x> @org/team | y ```');
    });

    it('puts the same in comparison.json, by cause, with the counts', () => {
        const json = JSON.parse(JSON.stringify(compare([ found(copilot0, [ rejected ], 'setup-failure') ], withoutSkills)));

        expect(json.failuresToLookInto).toEqual([ {
            cause: 'credential-rejected', said: "the agent's service rejected its credential", count: 1,
            runs: [ { id: 'copilot-0', agent: 'copilot', case: 'case-0', repeat: 1, condition: 'with-skills', outcome: 'setup-failure', evidence: [ { file: 'agent.log', text: rejected.evidence } ] } ],
        } ]);
    });
});

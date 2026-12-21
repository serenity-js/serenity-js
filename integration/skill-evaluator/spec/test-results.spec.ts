import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { runsTheTests } from '../src/sandbox-denials.ts';
import { copilotShellCalls } from '../src/streams.ts';
import { showsTestResults } from '../src/test-results.ts';

describe("a test call's results", () => {

    // a recorded run ran npm test -- --grep "Calculation jobs", twice: a scenario that failed, then passed, and called no API
    const recorded = copilotShellCalls(readFileSync(join(import.meta.dirname, 'fixtures', 'copilot-cli.tests-call-no-api.jsonl'), 'utf8'))
        .filter(call => runsTheTests(call.command));

    it("are in a recorded run's output, whether its scenario failed or passed", () => {
        expect(recorded.map(({ command }) => command)).toEqual([ 'npm test -- --grep "Calculation jobs"', 'npm test -- --grep "Calculation jobs"' ]);
        expect(recorded.map(({ output }) => showsTestResults(output))).toEqual([ true, true ]);
    });

    it.each([
        // mocha's, as its spec and dot reporters print them
        [ '2 passing (44ms)' ],
        [ '1 failing' ],
        [ '3 pending' ],
        [ '0 passing (1ms)' ],
        [ '✔ greets a visitor by name' ],
        // Serenity/JS's, a scenario's and an activity's outcome, and the summary's line of a category
        [ '✓ Execution successful (554ms)' ],
        [ '✓ Jobson submits a job to calculate "2 + 2" (0ms)' ],
        [ '✗ Execution failed with assertion error (27ms)' ],
        [ 'Calculation jobs: 1 failed, 1 total (27ms)' ],
        [ 'Math-js API:  2 successful, 2 total (55ms)' ],
    ])('are what mocha or Serenity/JS print: %s', line => {
        expect(showsTestResults([ 'some other line', line ])).toBe(true);
    });

    it.each([
        // what recorded runs printed when their tests didn't run
        [ 'Error: Cannot read package config /Users/user/.nvm/versions/node/v24.22.2/lib/node_modules/npm/package.json: operation not permitted.' ],
        [ 'zsh:1: operation not permitted: timeout' ],
        [ '> cross-env BASE_API_URL=http://127.0.0.1:4170/v4/ mocha --reporter dot' ],
        [ 'npm notice New major version of npm available! 11.19.1 -> 12.2.3' ],
        [ 'Error: spawn EPERM' ],
        [ 'Exit Code: 0' ],
        // what isn't a result, though it looks like one
        [ 'Scenarios: 2 passing in the last release' ],
        [ 'it says ✓ when it passes' ],
    ])("aren't anything else: %s", line => {
        expect(showsTestResults([ line ])).toBe(false);
    });

    it('are none in no output', () => {
        expect(showsTestResults([])).toBe(false);
    });
});

// The framework's own specs, in specs/, as validate checks them: every case, project and rule, and every pattern rule
// against its pass, fail and n/a examples, so a change to any of them is checked on every pull request.
import { copyFileSync, cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { validSpecs } from '../src/commands/specs-directory.ts';
import { validateSpecs } from '../src/commands/validate.ts';
import { evalRoot } from '../src/config.ts';

const SPECS = join(evalRoot, 'specs');

// validate diffs each of the patterns' examples with git, which took under a second locally; CI's macOS runners are
// slower, and slower still while other spec files run alongside
describe("the framework's specs", { timeout: 30_000 }, () => {

    it('are valid: every case, project and rule, with each pattern rule giving each of its examples the verdict its directory names', () => {
        const logged: string[] = [];

        validateSpecs(SPECS, message => logged.push(message));

        expect(logged).toEqual([ expect.stringMatching(/ is valid: \d+ cases?, \d+ projects? and \d+ rules?, with the patterns' \d+ examples? checked; \d+ rules? without a rule\.yml aren't scored: .+$/) ]);
    });

    it('have the pattern rules they had, so a rule whose patterns are removed, and whose examples go unchecked, is noticed', () => {
        const withPatterns = [ ...validSpecs(SPECS).rules.values() ].filter(rule => rule.patterns).map(rule => rule.name).sort();

        expect(withPatterns).toEqual([
            'actor-names', 'answering', 'awaiting', 'checks', 'clients-through-abilities', 'expectations', 'names-without-the',
            'no-clients-or-other-assertions', 'repeating', 'waiting',
        ]);
    });

    describe("once a pattern rule's pass example is changed to break the rule", () => {

        let temporary: string;

        beforeEach(() => {
            temporary = mkdtempSync(join(tmpdir(), 'skill-evaluator-framework-specs-'));
        });
        afterEach(() => rmSync(temporary, { recursive: true, force: true }));

        it("aren't, naming the example and the verdict it got", () => {
            const copy = join(temporary, 'specs');
            cpSync(SPECS, copy, { recursive: true });
            copyFileSync(join(SPECS, 'rules', 'awaiting', 'fail', 'nobody-waits-for-it.ts'), join(copy, 'rules', 'awaiting', 'pass', 'awaited.ts'));

            expect(() => validateSpecs(copy, () => undefined)).toThrow(/rules\/awaiting\/pass\/awaited\.ts: the rule's verdict is fail, .*, not pass/);
        });
    });
});

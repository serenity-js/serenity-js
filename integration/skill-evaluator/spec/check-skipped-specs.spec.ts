import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

describe('check-skipped-specs', () => {

    let directory: string;

    beforeEach(() => {
        directory = mkdtempSync(join(tmpdir(), 'skill-evaluator-skipped-'));
    });
    afterEach(() => rmSync(directory, { recursive: true, force: true }));

    /** What the script says of a vitest JSON report of specs, each by its describes and its status, with the `--may-skip` paths given */
    function check(specs: Array<[ describes: string[], status: 'passed' | 'skipped' ]>, ...maySkip: string[]): { exitCode: number | null, output: string } {
        const report = join(directory, 'report.json');
        writeFileSync(report, JSON.stringify({
            numTotalTests: specs.length,
            testResults: [ { name: 'spec/a.spec.ts', assertionResults: specs.map(([ ancestorTitles, status ], index) => ({ ancestorTitles, title: `spec ${ index }`, status })) } ],
        }));
        const { status, stdout, stderr } = spawnSync(process.execPath, [ join(import.meta.dirname, '..', 'bin', 'check-skipped-specs.ts'), report, ...maySkip.flatMap(path => [ '--may-skip', path ]) ], { encoding: 'utf8' });
        return { exitCode: status, output: `${ stdout }${ stderr }` };
    }

    it('accepts a run that skipped nothing, when nothing may be', () => {
        expect(check([ [ [ 'a' ], 'passed' ] ]).exitCode).toBe(0);
    });

    it('fails a skipped spec when nothing may be skipped', () => {
        expect(check([ [ [ 'needing a port', 'the server' ], 'skipped' ] ]).exitCode).toBe(1);
    });

    it('accepts the specs under a describe the run may skip, however deep, and a describe nested in another file or describe', () => {
        const specs: Array<[ string[], 'skipped' ]> = [
            [ [ 'needing a port', 'the server' ], 'skipped' ],
            [ [ 'the run command', 'needing a port', 'the server dies' ], 'skipped' ],
            [ [ 'sandboxed', 'under sandbox-exec', 'refuses' ], 'skipped' ],
        ];

        expect(check(specs, 'needing a port', 'sandboxed > under sandbox-exec').exitCode).toBe(0);
    });

    it('fails a skipped spec under another describe, or one whose name only contains the one the run may skip', () => {
        const result = check([ [ [ 'needing a port', 'ok' ], 'skipped' ], [ [ 'not needing a porter' ], 'skipped' ], [ [ 'other' ], 'skipped' ] ], 'needing a port');

        expect(result.exitCode).toBe(1);
        expect(result.output).toContain('2 spec(s) skipped that should have run');
    });
});

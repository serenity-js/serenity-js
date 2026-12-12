import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { loadConfig } from '../src/config.ts';
import { read } from '../src/schemas/problems.ts';

describe('the files the harness reads', () => {

    let directory: string;
    const write = (name: string, content: unknown) => {
        const file = join(directory, name);
        mkdirSync(join(file, '..'), { recursive: true });
        writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
        return file;
    };

    beforeEach(() => {
        directory = mkdtempSync(join(tmpdir(), 'skill-evaluator-config-'));
    });
    afterEach(() => rmSync(directory, { recursive: true, force: true }));

    it("names the file when it isn't JSON", () => {
        const file = write('case.json', '{ not json');

        expect(() => read(z.strictObject({ name: z.string() }), file)).toThrow(`${ file } isn't JSON`);
    });

    it('reports every field that is wrong, not just the first, each with its path and the file', () => {
        const file = write('case.json', { tags: [ 1, 'a', 2 ] });
        const schema = z.strictObject({ name: z.string({ error: 'a string' }), tags: z.array(z.string({ error: 'a string' })) });

        expect(() => read(schema, file)).toThrow([
            `${ file }: name is missing`,
            `${ file }: tags[0] is 1, not a string`,
            `${ file }: tags[2] is 2, not a string`,
        ].join('\n'));
    });

    describe('loadConfig', () => {

        const config = {
            models: { kiro: 'claude-sonnet-5.5', copilot: 'auto' }, apiServer: { port: 4170 }, runTimeoutMinutes: 30, testTimeoutMinutes: 10,
            verdict: { minPairs: 10, minLoadingPercent: 80, conventionsAllowancePoints: 5 },
        };

        it('reads config.json', () => {
            write('config.json', config);

            expect(loadConfig(directory)).toEqual(config);
        });

        it("reads the harness's own", () => {
            expect(Object.keys(loadConfig())).toEqual([ 'models', 'apiServer', 'runTimeoutMinutes', 'testTimeoutMinutes', 'verdict' ]);
        });

        it("sets the comparison's verdict's thresholds: 10 pairs of runs, loading in 80% of them, and conventions 5 points lower at most", () => {
            expect(loadConfig().verdict).toEqual({ minPairs: 10, minLoadingPercent: 80, conventionsAllowancePoints: 5 });
        });

        it.each([
            [ "a missing agent's model", { ...config, models: { kiro: 'claude-sonnet-5.5' } }, 'models.copilot is missing' ],
            [ 'a port that is not one', { ...config, apiServer: { port: '4170' } }, 'apiServer.port is "4170", not a port, 1 to 65535' ],
            [ 'a timeout that is not a number of minutes', { ...config, runTimeoutMinutes: 0 }, 'runTimeoutMinutes is 0, not a number of minutes, more than 0' ],
            [ 'a verdict decided on no pairs of runs', { ...config, verdict: { ...config.verdict, minPairs: 0 } }, 'verdict.minPairs is 0, not a whole number, 1 or more' ],
            [ 'a share of the runs that is no percentage', { ...config, verdict: { ...config.verdict, minLoadingPercent: 120 } }, 'verdict.minLoadingPercent is 120, not a percentage, 0 to 100' ],
            [ 'an allowance below none', { ...config, verdict: { ...config.verdict, conventionsAllowancePoints: -1 } }, 'verdict.conventionsAllowancePoints is -1, not a number of points, 0 to 100' ],
            [ 'no thresholds', { ...config, verdict: undefined }, 'verdict is missing' ],
        ])('names the field and the file for %s', (_, content, problem) => {
            const file = write('config.json', content);

            expect(() => loadConfig(directory)).toThrow(expect.objectContaining({ message: `${ file }: ${ problem }` }));
        });
    });
});

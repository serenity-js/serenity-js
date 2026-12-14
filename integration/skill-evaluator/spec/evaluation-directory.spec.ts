import { describe, expect, it } from 'vitest';

import { Comparison } from '../src/results/comparison.ts';
import { EvaluationDirectory } from '../src/results/evaluation-directory.ts';
import { MemoryFilesystem } from './memory-filesystem.ts';
import { runs } from './records.ts';

describe("an evaluation's results", () => {

    it("have a results directory for each condition, the local API server's log of every run, and the comparison of the conditions, as JSON and as markdown", () => {
        const files = new MemoryFilesystem();
        const evaluation = new EvaluationDirectory('/out/e', files);
        const comparison = Comparison.of(runs('kiro', { correct: 2, of: 2 }), runs('kiro', { correct: 1, of: 2, skills: false }), { minPairs: 10, minLoadingPercent: 80, conventionsAllowancePoints: 5 }, { kiro: 'claude-sonnet-5.5' });

        evaluation.saveComparison(comparison);

        expect([ evaluation.condition('with-skills').directory, evaluation.condition('without-skills').directory ]).toEqual([ '/out/e/with-skills', '/out/e/without-skills' ]);
        expect(evaluation.serverLog).toBe('/out/e/server.jsonl');
        expect(files.files.get('/out/e/comparison.json')).toBe(`${ JSON.stringify(comparison, null, 2) }\n`);
        expect(files.files.get('/out/e/comparison.md')).toBe(comparison.toMarkdown());
    });
});

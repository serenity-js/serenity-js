import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { adapterOf, AGENTS, otherProblems } from '../src/agents/index.ts';

describe('the agents', () => {

    it("say what else of the user's would reach their runs: Copilot's personal skills only", () => {
        const home = mkdtempSync(join(tmpdir(), 'skill-evaluator-agents-home-'));
        try {
            mkdirSync(join(home, '.agents', 'skills'), { recursive: true });

            expect(adapterOf('kiro').otherProblems(home)).toEqual([]);
            expect(otherProblems([ 'kiro' ], home)).toEqual([]);
            expect(otherProblems([ 'kiro', 'copilot' ], home)).toEqual(adapterOf('copilot').otherProblems(home));
            expect(otherProblems([ 'copilot' ], home)).toHaveLength(1);
        }
        finally {
            rmSync(home, { recursive: true, force: true });
        }
    });

    it('say where their agent reads skills from, which includes where npx skills links them', () => {
        for (const agent of AGENTS) {
            expect(adapterOf(agent).skills.reads).toContain(adapterOf(agent).skills.directory);
        }
    });
});

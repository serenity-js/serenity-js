import { describe, expect, it } from 'vitest';

import { scoreReads } from '../src/loading.ts';
import type { SkillRead } from '../src/streams.ts';

const read = (file: string): SkillRead => ({ file, via: 'read' });

describe('scoreReads', () => {

    it('counts a run as loading the right skills when it read every file its case needs, whatever else it read', () => {
        expect(scoreReads([ 'serenity-js-screenplay/references/questions.md' ], [ read('serenity-js-screenplay/references/questions.md'), read('serenity-js-screenplay/SKILL.md') ])).toEqual({
            needed: [ 'serenity-js-screenplay/references/questions.md' ],
            read: [ 'serenity-js-screenplay/SKILL.md', 'serenity-js-screenplay/references/questions.md' ],
            missing: [],
            right: true,
        });
    });

    it("doesn't, when a needed file wasn't read, even if the skill's SKILL.md was, and says which", () => {
        const score = scoreReads([ 'serenity-js-screenplay/references/tasks.md' ], [ { file: 'serenity-js-screenplay/SKILL.md', via: 'skill-tool' } ]);

        expect(score).toMatchObject({ missing: [ 'serenity-js-screenplay/references/tasks.md' ], right: false });
    });

    it.each([ 'read', 'skill-tool', 'shell' ] as const)('counts a file read with %s', via => {
        expect(scoreReads([ 'serenity-js-writing-tests/SKILL.md' ], [ { file: 'serenity-js-writing-tests/SKILL.md', via } ]).right).toBe(true);
    });

    it("counts a run of a case that needs no skill as right, whatever it read, which it lists: reading a skill it didn't need isn't wrong", () => {
        expect(scoreReads([], []).right).toBe(true);
        expect(scoreReads([], [ read('serenity-js-writing-tests/SKILL.md') ])).toEqual({ needed: [], read: [ 'serenity-js-writing-tests/SKILL.md' ], missing: [], right: true });
    });

    it('lists each file once, in order', () => {
        expect(scoreReads([ 'b.md', 'a.md', 'b.md' ], [ read('a.md'), read('a.md') ])).toEqual({ needed: [ 'a.md', 'b.md' ], read: [ 'a.md' ], missing: [ 'b.md' ], right: false });
    });
});

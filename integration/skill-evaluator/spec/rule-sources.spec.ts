import { describe, expect, it } from 'vitest';

import { InstalledSkills } from '../src/installed-skills.ts';
import { anchorsOf, unshippedSourcesOf } from '../src/rule-sources.ts';
import { MemoryFilesystem } from './memory-filesystem.ts';

describe('the sources of rules, the sections of the skills that teach them', () => {

    const project = '/work/projects/with-skills';
    const GREETINGS = [ '# Writing greetings', '', '## Declaring values', '', 'Use const.', '', '## Comparing `values`', '', 'Use ===.', '' ].join('\n');

    const installed = (files: Record<string, string> = { '@example/greetings/skills/writing-greetings/SKILL.md': GREETINGS }) => {
        const filesystem = new MemoryFilesystem();
        for (const [ file, content ] of Object.entries(files)) {
            filesystem.writeFile(`${ project }/node_modules/${ file }`, content);
        }
        return new InstalledSkills(project, filesystem);
    };
    const rule = (name: string, source: string) => ({ name, frontmatter: { source } });

    describe('when every source is shipped', () => {

        it('gives no warning, whether the source names a section of the skill file as its heading is written, or as GitHub makes its anchor', () => {
            const rules = [
                rule('const-over-let', '@example/greetings/writing-greetings/SKILL.md#declaring-values'),
                rule('strict-equality', '@example/greetings/writing-greetings/SKILL.md#comparing-values'),
            ];

            expect(unshippedSourcesOf(rules, installed())).toBeUndefined();
        });

        it('gives no warning for a set of rules that has none, or one whose frontmatter is unreadable, which validate reports itself', () => {
            expect(unshippedSourcesOf([], installed())).toBeUndefined();
            expect(unshippedSourcesOf([ { name: 'broken', frontmatter: undefined } ], installed())).toBeUndefined();
        });
    });

    describe("when a source's skill file isn't shipped", () => {

        it('names the file, and the rules that cite it, whichever sections they name, in one message', () => {
            const rules = [
                rule('cast', '@serenity-js/mocha/serenity-js-writing-tests/SKILL.md#give-actors-their-abilities'),
                rule('checks', '@serenity-js/mocha/serenity-js-writing-tests/SKILL.md#check-outcomes'),
                rule('const-over-let', '@example/greetings/writing-greetings/SKILL.md#declaring-values'),
            ];

            expect(unshippedSourcesOf(rules, installed())).toBe(
                "2 rules name a source the packages don't ship: @serenity-js/mocha/serenity-js-writing-tests/SKILL.md isn't shipped (cast, checks)"
            );
        });

        it('names a skill file that the package ships under another skill, or another path, as one that is not', () => {
            const rules = [
                rule('one', '@example/greetings/other-skill/SKILL.md#naming'),
                rule('two', '@example/greetings/writing-greetings/references/tone.md#naming'),
            ];

            expect(unshippedSourcesOf(rules, installed())).toBe(
                "2 rules name a source the packages don't ship: @example/greetings/other-skill/SKILL.md isn't shipped (one); @example/greetings/writing-greetings/references/tone.md isn't shipped (two)"
            );
        });
    });

    describe("when a source's skill file is shipped, but has no heading for its section", () => {

        it('names the file and the section, and the rules that cite it', () => {
            const rules = [
                rule('naming', '@example/greetings/writing-greetings/SKILL.md#naming'),
                rule('const-over-let', '@example/greetings/writing-greetings/SKILL.md#declaring-values'),
            ];

            expect(unshippedSourcesOf(rules, installed())).toBe(
                "1 rule names a source the packages don't ship: @example/greetings/writing-greetings/SKILL.md has no heading for #naming (naming)"
            );
        });

        it('names both kinds of source together', () => {
            const rules = [
                rule('naming', '@example/greetings/writing-greetings/SKILL.md#naming'),
                rule('cast', '@serenity-js/mocha/serenity-js-writing-tests/SKILL.md#cast'),
            ];

            expect(unshippedSourcesOf(rules, installed())).toBe(
                "2 rules name a source the packages don't ship: @example/greetings/writing-greetings/SKILL.md has no heading for #naming (naming); @serenity-js/mocha/serenity-js-writing-tests/SKILL.md isn't shipped (cast)"
            );
        });
    });

    describe('the anchors of a Markdown file', () => {

        it("are its headings', as GitHub works them out: lower case, without punctuation or the marks of code and links, with a hyphen for each space", () => {
            const markdown = [
                '# Give actors `CallAnApi` in the Cast',
                '## Choose the base URL and the path together',
                '### What\'s [a link](https://example.org/x) & "quotes"?',
                '#### Trailing marks ####',
                '',
            ].join('\n');

            expect(anchorsOf(markdown)).toEqual([
                'give-actors-callanapi-in-the-cast',
                'choose-the-base-url-and-the-path-together',
                'whats-a-link--quotes',
                'trailing-marks',
            ]);
        });

        it('number a heading that repeats, as GitHub does', () => {
            expect(anchorsOf('## Examples\n\n## Examples\n\n## Examples\n')).toEqual([ 'examples', 'examples-1', 'examples-2' ]);
        });

        it("leave out what's in a fenced block, where a line that starts with # is a comment", () => {
            expect(anchorsOf([ '## Real', '', '```bash', '# not a heading', '```', '', '~~~', '## nor this', '~~~', '' ].join('\n'))).toEqual([ 'real' ]);
        });
    });
});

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

    describe("when a source can't be looked up as a shipped file", () => {

        it('treats a section with a # in it as one no heading has, naming all of it', () => {
            expect(unshippedSourcesOf([ rule('odd', '@example/greetings/writing-greetings/SKILL.md#a#b') ], installed())).toBe(
                "1 rule cites a skill file or section the packages don't ship: @example/greetings/writing-greetings/SKILL.md has no heading for #a#b (odd)"
            );
        });

        it("says the file isn't shipped, rather than fail, when it's a directory, which can't be read, or leads out of the package's skills/", () => {
            const filesystem = new MemoryFilesystem();
            filesystem.writeFile(`${ project }/node_modules/@example/greetings/skills/writing-greetings/SKILL.md`, GREETINGS);
            filesystem.readFile = path => {
                if (path.endsWith('/references')) {
                    throw new Error('EISDIR: illegal operation on a directory, read');
                }
                return MemoryFilesystem.prototype.readFile.call(filesystem, path);
            };
            const rules = [ rule('dir', '@example/greetings/writing-greetings/references#x'), rule('out', '@example/greetings/writing-greetings/../../../../../x.md#x') ];

            expect(unshippedSourcesOf(rules, new InstalledSkills(project, filesystem))).toBe(
                "2 rules cite a skill file or section the packages don't ship: @example/greetings/writing-greetings/references isn't shipped (dir); @example/greetings/writing-greetings/../../../../../x.md isn't shipped (out)"
            );
        });
    });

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
                "2 rules cite a skill file or section the packages don't ship: @serenity-js/mocha/serenity-js-writing-tests/SKILL.md isn't shipped (cast, checks)"
            );
        });

        it('names a skill file that the package ships under another skill, or another path, as one that is not', () => {
            const rules = [
                rule('one', '@example/greetings/other-skill/SKILL.md#naming'),
                rule('two', '@example/greetings/writing-greetings/references/tone.md#naming'),
            ];

            expect(unshippedSourcesOf(rules, installed())).toBe(
                "2 rules cite a skill file or section the packages don't ship: @example/greetings/other-skill/SKILL.md isn't shipped (one); @example/greetings/writing-greetings/references/tone.md isn't shipped (two)"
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
                "1 rule cites a skill file or section the packages don't ship: @example/greetings/writing-greetings/SKILL.md has no heading for #naming (naming)"
            );
        });

        it('names both kinds of source together', () => {
            const rules = [
                rule('naming', '@example/greetings/writing-greetings/SKILL.md#naming'),
                rule('cast', '@serenity-js/mocha/serenity-js-writing-tests/SKILL.md#cast'),
            ];

            expect(unshippedSourcesOf(rules, installed())).toBe(
                "2 rules cite a skill file or section the packages don't ship: @example/greetings/writing-greetings/SKILL.md has no heading for #naming (naming); @serenity-js/mocha/serenity-js-writing-tests/SKILL.md isn't shipped (cast)"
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

        it('close a fenced block only with a fence of the same character, at least as long, and nothing after it', () => {
            const markdown = [ '````md', '```', '# inside', '```js', '# still inside', '````', '', '## After', '' ].join('\n');

            expect(anchorsOf(markdown)).toEqual([ 'after' ]);
        });

        it('leave out the YAML frontmatter of a skill, where a line that starts with # is a comment', () => {
            expect(anchorsOf([ '---', 'name: a-skill', '# a comment', '---', '', '# Title', '' ].join('\n'))).toEqual([ 'title' ]);
        });

        it('keep a heading that repeats unique, even when another heading has the number it would get', () => {
            expect(anchorsOf('## Examples\n\n## Examples 1\n\n## Examples\n')).toEqual([ 'examples', 'examples-1', 'examples-2' ]);
            expect(anchorsOf('## A\n\n## A\n\n## A 1\n')).toEqual([ 'a', 'a-1', 'a-1-1' ]);
        });

        it("leave out what's in a fenced block, where a line that starts with # is a comment", () => {
            expect(anchorsOf([ '## Real', '', '```bash', '# not a heading', '```', '', '~~~', '## nor this', '~~~', '' ].join('\n'))).toEqual([ 'real' ]);
        });
    });
});

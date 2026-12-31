// What a rule's `source`, the section of a skill that teaches its practice, says that the packages don't yet ship.
// Rules come before the skills that teach them, so a source that points nowhere is a warning, never a failure.
import type { InstalledSkills } from './installed-skills.ts';

/** What a rule has of the source: its name, and its frontmatter, when it could be read */
export interface RuleSource {
    name: string;
    frontmatter?: { source: string };
}

const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;

/** The anchor GitHub gives a heading: its text without links and code marks, in lower case, without punctuation, with a hyphen for each space */
const slugOf = (heading: string): string => heading
    .replaceAll(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replaceAll('`', '')
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '')
    .replaceAll(' ', '-');

/**
 * The anchors of a Markdown file's headings, in order, as GitHub works them out, for the headings a skill has: a heading
 * that repeats gets -1, -2 and so on. A line that starts with # in a fenced block, or in the YAML frontmatter, isn't a
 * heading. It's an approximation, which doesn't know setext headings, headings in quotes or lists, or emphasis and HTML
 * in a heading's text.
 */
export function anchorsOf(markdown: string): string[] {
    const used = new Set<string>();
    const repeats = new Map<string, number>();
    let fence: { mark: string, length: number } | undefined;
    const anchors: string[] = [];
    const lines = markdown.split(/\r?\n/);
    let first = 0;
    if (lines[0]?.trimEnd() === '---') {
        const end = lines.findIndex((line, index) => index > 0 && line.trimEnd() === '---');
        first = end === -1 ? 0 : end + 1;
    }
    for (const line of lines.slice(first)) {
        const opening = FENCE.exec(line);
        if (fence === undefined && opening !== null && ! (opening[1][0] === '`' && opening[2].includes('`'))) {
            fence = { mark: opening[1][0], length: opening[1].length };
            continue;
        }
        if (fence !== undefined) {
            // only a fence of at least as many of the same character, with nothing after it, closes the block
            const closing = FENCE.exec(line);
            if (closing !== null && closing[1][0] === fence.mark && closing[1].length >= fence.length && closing[2].trim() === '') {
                fence = undefined;
            }
            continue;
        }
        const heading = HEADING.exec(line)?.[2];
        if (heading === undefined) {
            continue;
        }
        const slug = slugOf(heading);
        let count = repeats.get(slug) ?? 0;
        let anchor = count === 0 ? slug : `${ slug }-${ count }`;
        while (count > 0 && used.has(anchor)) {
            anchor = `${ slug }-${ ++count }`;
        }
        repeats.set(slug, count + 1);
        used.add(anchor);
        anchors.push(anchor);
    }
    return anchors;
}

/**
 * One message naming the rules whose source `installed` doesn't ship, and which source: a skill file no package ships,
 * or one that has no heading for the source's section. `undefined` when every source is shipped.
 */
export function unshippedSourcesOf(rules: Iterable<RuleSource>, installed: InstalledSkills): string | undefined {
    const unshipped = new Map<string, string[]>();
    const named = new Set<string>();
    for (const { name, frontmatter } of rules) {
        if (frontmatter === undefined) {
            continue;
        }
        // the first #, since a section is everything after it, and one with another # in it matches no anchor
        const hash = frontmatter.source.indexOf('#');
        const file = frontmatter.source.slice(0, hash);
        const section = frontmatter.source.slice(hash + 1);
        const contents = installed.contentsOf(file);
        const problem = contents === undefined
            ? `${ file } isn't shipped`
            : anchorsOf(contents).includes(section) ? undefined : `${ file } has no heading for #${ section }`;
        if (problem !== undefined) {
            unshipped.set(problem, [ ...unshipped.get(problem) ?? [], name ]);
            named.add(name);
        }
    }
    if (unshipped.size === 0) {
        return undefined;
    }
    return `${ named.size } rule${ named.size === 1 ? ' cites' : 's cite' } a skill file or section the packages don't ship: ${
        [ ...unshipped ].map(([ problem, names ]) => `${ problem } (${ names.join(', ') })`).join('; ') }`;
}

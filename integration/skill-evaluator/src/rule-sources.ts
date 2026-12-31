// What a rule's `source`, the section of a skill that teaches its practice, says that the packages don't yet ship.
// Rules come before the skills that teach them, so a source that points nowhere is a warning, never a failure.
import type { InstalledSkills } from './installed-skills.ts';

/** What a rule has of the source: its name, and its frontmatter, when it could be read */
export interface RuleSource {
    name: string;
    frontmatter?: { source: string };
}

const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/** The anchor GitHub gives a heading: its text without links and code marks, in lower case, without punctuation, with a hyphen for each space */
const slugOf = (heading: string): string => heading
    .replaceAll(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replaceAll('`', '')
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '')
    .replaceAll(' ', '-');

/**
 * The anchors of a Markdown file's headings, in order, as GitHub works them out: a heading that repeats gets -1, -2
 * and so on. A line that starts with # in a fenced block isn't a heading.
 */
export function anchorsOf(markdown: string): string[] {
    const seen = new Map<string, number>();
    let fence: string | undefined;
    const anchors: string[] = [];
    for (const line of markdown.split(/\r?\n/)) {
        const opening = FENCE.exec(line)?.[1];
        if (opening !== undefined) {
            if (fence === undefined) {
                fence = opening[0];
            }
            else if (opening[0] === fence) {
                fence = undefined;
            }
            continue;
        }
        const heading = fence === undefined ? HEADING.exec(line)?.[2] : undefined;
        if (heading === undefined) {
            continue;
        }
        const slug = slugOf(heading);
        const count = seen.get(slug) ?? 0;
        seen.set(slug, count + 1);
        anchors.push(count === 0 ? slug : `${ slug }-${ count }`);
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
        const [ file, section ] = frontmatter.source.split('#');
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
    return `${ named.size } rule${ named.size === 1 ? '' : 's' } name${ named.size === 1 ? 's' : '' } a source the packages don't ship: ${
        [ ...unshipped ].map(([ problem, names ]) => `${ problem } (${ names.join(', ') })`).join('; ') }`;
}

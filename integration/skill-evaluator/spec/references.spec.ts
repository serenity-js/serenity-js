import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { checkReferences, type CheckReferencesArguments } from '../src/commands/check-references.ts';
import { madeWrong, markersIn, referenceFilesOf } from '../src/references.ts';

describe('a reference solution', () => {

    const expected = join(import.meta.dirname, 'fixtures', 'specs', 'cases', 'greet-a-visitor', 'expected');

    it("is read from its directory, by its files' paths in it", () => {
        expect([ ...referenceFilesOf(expected).keys() ]).toEqual([ 'spec/greeting.spec.ts', 'src/greeting.ts' ]);
        expect(() => referenceFilesOf(join(expected, 'none'))).toThrow(`there's no reference solution in ${ join(expected, 'none') }`);
    });

    it('marks its expected value once, with what makes it wrong, which its marker can make', () => {
        expect(markersIn(referenceFilesOf(expected))).toHaveLength(1);
        expect(() => madeWrong(referenceFilesOf(expected))).not.toThrow();
    });
});

describe('making a reference wrong', () => {

    const files = (spec: string) => new Map([ [ 'spec/x.spec.ts', spec ] ]);

    it('replaces what the marker names on its own line, and leaves the rest of the file as it was', () => {
        const wrong = madeWrong(files([
            "Ensure.that(Result(), equals('7')),    // wrong: '7' => '8'",
            "Ensure.that(Other(), equals('7')),",
        ].join('\n')));

        expect(wrong.get('spec/x.spec.ts')).toBe([
            "Ensure.that(Result(), equals('8')),    // wrong: '7' => '8'",
            "Ensure.that(Other(), equals('7')),",
        ].join('\n'));
    });

    it("refuses a marker whose value isn't on its line, so a stale marker can't make a check pass", () => {
        expect(() => madeWrong(files("Ensure.that(Result(), equals('7')),    // wrong: '6' => '8'")))
            .toThrow("spec/x.spec.ts:1: the marker makes '6' wrong, but the code on its line doesn't have '6'");
    });

    it('refuses a reference with more than one marker, or none', () => {
        expect(() => madeWrong(files('equals(1)    // wrong: 1 => 2\nequals(3)    // wrong: 3 => 4')))
            .toThrow('the reference solution has 2 markers of its expected value; it needs exactly one');
        expect(() => madeWrong(files('equals(1)')))
            .toThrow('the reference solution has 0 markers of its expected value; it needs exactly one');
    });

    // $& stands for the value made wrong, $$ for one $, and $` for what came before it, when a replacement is a
    // string rather than a callback, so each would make the reference something other than what the marker says
    it.each([
        [ "'$&8'", "Ensure.that(Result(), equals('$&8')),    // wrong: '7' => '$&8'" ],
        [ "'$$8'", "Ensure.that(Result(), equals('$$8')),    // wrong: '7' => '$$8'" ],
        [ "'x$`y'", "Ensure.that(Result(), equals('x$`y')),    // wrong: '7' => 'x$`y'" ],
    ])('puts a value with %s in it in as it is, rather than letting its $ tokens stand for the code around it', (to, expected) => {
        const wrong = madeWrong(files(`Ensure.that(Result(), equals('7')),    // wrong: '7' => ${ to }`));

        expect(wrong.get('spec/x.spec.ts')).toBe(expected);
    });
});

const argsFor = (specs: string, out: string): CheckReferencesArguments => ({
    specs, out, template: '/no-such-template', work: '/no-such-work', unsandboxed: false,
});

describe('check-references', () => {

    it("refuses to check anything where sandbox-exec can't start, before it reads the specs, packs or prepares anything", async () => {
        const args = argsFor('/no-such-specs', '/no-such-out');

        await expect(checkReferences(args, { sandboxProblems: () => [ "sandbox-exec can't start here" ] }))
            .rejects.toThrow("nothing checked: sandbox-exec can't start here");
    });
});

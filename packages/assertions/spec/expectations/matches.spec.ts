import { expect } from '@integration/testing-tools';
import { actorCalled, AssertionError } from '@serenity-js/core';
import { trimmed } from '@serenity-js/core/io';
import { describe, it } from 'mocha';
import { given } from 'mocha-testdata';

import { containItemsWhereEachItem, Ensure, matches, not } from '../../src/index.js';

describe('matches', () => {

    it('allows for the actor flow to continue when the "actual" matches the "expected"', () => {
        return expect(actorCalled('Astrid').attemptsTo(
            Ensure.that('Hello World!', matches(/^[Hh]ello [Ww]orld!?$/)),
        )).to.be.fulfilled;
    });

    it('breaks the actor flow when "actual" does not match the "expected"', () => {
        return expect(actorCalled('Astrid').attemptsTo(
            Ensure.that('Hello World!', matches(/mundo$/gi)),
        )).to.be.rejectedWith(AssertionError, trimmed`
            | Expected "Hello World!" to match /mundo$/gi
            |
            | Expectation: matches(/mundo$/gi)
            |
            | Expected RegExp: /mundo$/gi
            | Received string: Hello World!`);
    });

    describe('when the regular expression remembers its last match', () => {

        given([
            { description: 'global', pattern: () => /item/g },
            { description: 'sticky', pattern: () => /item/y },
        ]).
        it('checks every item of a list from its beginning', ({ pattern }: { pattern: () => RegExp }) =>
            expect(actorCalled('Astrid').attemptsTo(
                Ensure.that([ 'item 1', 'item 2', 'item 3' ], containItemsWhereEachItem(matches(pattern()))),
            )).to.be.fulfilled
        );

        it('breaks the actor flow when a negated pattern was already used in another assertion', () => {
            const pattern = /error/g;

            return expect(actorCalled('Astrid').attemptsTo(
                Ensure.that('error 1', matches(pattern)),
                Ensure.that('error 2', not(matches(pattern))),
            )).to.be.rejectedWith(AssertionError, 'Expected "error 2" to not match /error/g');
        });

        given([
            { description: 'unused', lastIndex: 0 },
            { description: 'already used', lastIndex: 3 },
        ]).
        it('does not change the lastIndex of the original', async ({ lastIndex }: { lastIndex: number }) => {
            const pattern = /foo/g;
            pattern.lastIndex = lastIndex;

            await actorCalled('Astrid').attemptsTo(
                Ensure.that('foo', matches(pattern)),
                Ensure.that('foo', matches(pattern)),
            );

            expect(pattern.lastIndex).to.equal(lastIndex);
        });
    });

    it('contributes to a human-readable description', () => {
        expect(Ensure.that('Hello World!', matches(/^[Hh]ello [Ww]orld!?$/g)).toString())
            .to.equal(`#actor ensures that "Hello World!" does match /^[Hh]ello [Ww]orld!?$/g`);
    });
});

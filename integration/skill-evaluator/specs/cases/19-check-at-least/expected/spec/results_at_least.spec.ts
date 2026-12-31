import 'mocha';

import { Ensure } from '@serenity-js/assertions';
import { actorCalled, Expectation } from '@serenity-js/core';
import { GetRequest, LastResponse, Send } from '@serenity-js/rest';

// the assertions library has no expectation for "at least", and three scenarios need one
const isAtLeast = Expectation.define(
    'isAtLeast',
    'have value of at least',
    (actual: number, expected: number) => actual >= expected,
);

const Calculation = (expression: string) =>
    Send.a(GetRequest.to('/v4').using({ params: { expr: expression } }));

describe('Results', () => {

    it('of 7 / 2 are at least 3.5', () =>
        actorCalled('Apisitt').attemptsTo(
            Calculation('7 / 2'),
            Ensure.that(LastResponse.body<number>(), isAtLeast(3.5)),
        ));

    it('of 100 / 8 are at least 12.5', () =>
        actorCalled('Apisitt').attemptsTo(
            Calculation('100 / 8'),
            Ensure.that(LastResponse.body<number>(), isAtLeast(12.5)),    // wrong: isAtLeast(12.5) => isAtLeast(13)
        ));

    it('of 2 ^ 10 are at least 1024', () =>
        actorCalled('Apisitt').attemptsTo(
            Calculation('2 ^ 10'),
            Ensure.that(LastResponse.body<number>(), isAtLeast(1024)),
        ));
});

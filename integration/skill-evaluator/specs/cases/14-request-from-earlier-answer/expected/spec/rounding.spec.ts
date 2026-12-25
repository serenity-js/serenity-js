import 'mocha';

import { Ensure, equals } from '@serenity-js/assertions';
import { actorCalled } from '@serenity-js/core';
import { GetRequest, LastResponse, Send } from '@serenity-js/rest';

import { RoundedValue, RoundToSignificantDigits } from '../src/rounding';

describe('Rounding', () => {

    it('rounds the result of an earlier calculation to the given number of significant digits', () =>
        actorCalled('Apisitt').attemptsTo(
            Send.a(GetRequest.to('/v4').using({ params: { expr: '9 / 4' } })),
            Ensure.that(LastResponse.status(), equals(200)),
            RoundToSignificantDigits(LastResponse.body<number>().as(String), 2),
            Ensure.that(RoundedValue(), equals('2.3')),    // wrong: '2.3' => '2.2'
        ));
});

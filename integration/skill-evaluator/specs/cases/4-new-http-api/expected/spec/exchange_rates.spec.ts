import 'mocha';

import { Ensure, equals, isGreaterThan } from '@serenity-js/assertions';
import { actorCalled } from '@serenity-js/core';
import { GetRequest, LastResponse, Send } from '@serenity-js/rest';

interface ExchangeRates {
    rates: { USD: number };
}

describe('Exchange rates', () => {

    it('give the latest rate from euros to US dollars as a positive number', () =>
        actorCalled('Frankie').attemptsTo(
            Send.a(GetRequest.to('latest').using({ params: { base: 'EUR', symbols: 'USD' } })),
            Ensure.that(LastResponse.status(), equals(200)),
            Ensure.that(LastResponse.body<ExchangeRates>().rates.USD, isGreaterThan(0)),    // wrong: isGreaterThan(0) => isGreaterThan(1000)
        ));
});

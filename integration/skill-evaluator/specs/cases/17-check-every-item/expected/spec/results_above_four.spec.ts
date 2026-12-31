import 'mocha';

import { containItemsWhereEachItem, Ensure, isGreaterThan } from '@serenity-js/assertions';
import { actorCalled } from '@serenity-js/core';
import { LastResponse, PostRequest, Send } from '@serenity-js/rest';

const Results = () =>
    LastResponse.body<{ result: string[] }>().result
        .as(results => results.map(Number))
        .describedAs('the results');

describe('Calculating several expressions in one request', () => {

    it('gives results that are all greater than 4', () =>
        actorCalled('Apisitt').attemptsTo(
            Send.a(PostRequest.to('/v4').with({ expr: [ '3 * 4', '9 / 2', '2 ^ 5' ] })),
            Ensure.that(Results(), containItemsWhereEachItem(isGreaterThan(4))),    // wrong: isGreaterThan(4) => isGreaterThan(40)
        ));
});

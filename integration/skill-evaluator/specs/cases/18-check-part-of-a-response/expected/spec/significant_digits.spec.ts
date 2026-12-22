import 'mocha';

import { Ensure, equals } from '@serenity-js/assertions';
import { actorCalled } from '@serenity-js/core';
import { LastResponse, PostRequest, Send } from '@serenity-js/rest';

interface CalculatedExpressions {
    result: string[];
    error: string | null;
}

describe('Calculating to a number of significant digits', () => {

    it('gives a result with the digits asked for, and no error', () =>
        actorCalled('Apisitt').attemptsTo(
            Send.a(PostRequest.to('/v4').with({ expr: [ '4 / 3' ], precision: 2 })),
            Ensure.that(LastResponse.body<CalculatedExpressions>().error, equals(null)),    // eslint-disable-line unicorn/no-null
            Ensure.that(LastResponse.body<CalculatedExpressions>().result[0], equals('1.3')),    // wrong: equals('1.3') => equals('1.4')
        ));
});

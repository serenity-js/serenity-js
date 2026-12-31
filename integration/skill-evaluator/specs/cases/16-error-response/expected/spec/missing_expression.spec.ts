import 'mocha';

import { Ensure, equals, includes } from '@serenity-js/assertions';
import { actorCalled } from '@serenity-js/core';
import { GetRequest, LastResponse, Send } from '@serenity-js/rest';

describe('Math-js API', () => {

    it('refuses a request that has no expression', () =>
        actorCalled('Apisitt').attemptsTo(
            Send.a(GetRequest.to('/v4')),
            Ensure.that(LastResponse.status(), equals(400)),    // wrong: equals(400) => equals(200)
            Ensure.that(LastResponse.body<string>(), includes('"expr" missing')),
        ));
});

import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { LastResponse, PostRequest, PutRequest, Send } from '@serenity-js/rest'
import { describe, it } from 'mocha'

import { Role } from '../src/roles'

describe('Discount codes', () => {

    it('are accepted while they are valid', async () => {
        await actorCalled(Role.Customer).attemptsTo(
            Send.a(PostRequest.to('/basket/items').with({ productId: 'book-42', quantity: 2 })),
            Ensure.that(LastResponse.status(), equals(201)),
            Send.a(PutRequest.to('/basket/discount-code').with({ code: 'SPRING10' })),
            Ensure.that(LastResponse.status(), equals(200)),
        )
    })

    it('are rejected once they have expired', async () => {
        await actorCalled(Role.Customer).attemptsTo(
            Send.a(PostRequest.to('/basket/items').with({ productId: 'book-42', quantity: 2 })),
            Ensure.that(LastResponse.status(), equals(201)),
            Send.a(PutRequest.to('/basket/discount-code').with({ code: 'WINTER10' })),
            Ensure.that(LastResponse.status(), equals(422)),
        )
    })
})

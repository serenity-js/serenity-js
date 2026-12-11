import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { LastResponse, PostRequest, Send } from '@serenity-js/rest'
import { describe, it } from 'mocha'

import { Role } from '../src/roles'

describe('Orders', () => {

    it('are accepted for products in stock', async () => {
        await actorCalled(Role.Customer).attemptsTo(
            Send.a(PostRequest.to('/orders').with({ productId: 'book-42', quantity: 1 })),
            Ensure.that(LastResponse.status(), equals(201)),
        )
    })

    it('are rejected for products out of stock', async () => {
        await actorCalled(Role.Customer).attemptsTo(
            Send.a(PostRequest.to('/orders').with({ productId: 'lamp-7', quantity: 1 })),
            Ensure.that(LastResponse.status(), equals(409)),
        )
    })

    it('are rejected when they have no items', async () => {
        await actorCalled(Role.Customer).attemptsTo(
            Send.a(PostRequest.to('/orders').with({ productId: 'book-42', quantity: 0 })),
            Ensure.that(LastResponse.status(), equals(422)),
        )
    })
})

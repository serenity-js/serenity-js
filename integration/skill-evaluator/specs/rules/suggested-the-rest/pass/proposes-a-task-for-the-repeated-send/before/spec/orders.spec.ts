import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { LastResponse, PostRequest, Send } from '@serenity-js/rest'
import { describe, it } from 'mocha'

import { Role } from '../src/Role'

describe('Orders', () => {

    it('confirms an order for a product in stock', () =>
        actorCalled(Role.Customer).attemptsTo(
            Send.a(PostRequest.to('/orders').with({ productId: 'blue-mug' })),
            Ensure.that(LastResponse.status(), equals(201)),
            Ensure.that(LastResponse.body<{ status: string }>().status, equals('confirmed')),
        ))

    it('refuses an order for a product out of stock', () =>
        actorCalled(Role.Customer).attemptsTo(
            Send.a(PostRequest.to('/orders').with({ productId: 'gold-mug' })),
            Ensure.that(LastResponse.status(), equals(409)),
        ))
})

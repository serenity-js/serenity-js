import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { LastResponse, PostRequest, Send } from '@serenity-js/rest'
import { describe, it } from 'mocha'

import { Role } from '../src/Role'

describe('Checkout', () => {

    it('charges the price of the product in the basket', () =>
        actorCalled(Role.Customer).attemptsTo(
            Send.a(PostRequest.to('/basket/items').with({ productId: 'blue-mug' })),
            Send.a(PostRequest.to('/checkout')),
            Ensure.that(LastResponse.status(), equals(201)),
            Ensure.that(LastResponse.body<{ total: number }>().total, equals(25)),
        ))

    it('charges the price of every product in the basket', () =>
        actorCalled(Role.Customer).attemptsTo(
            Send.a(PostRequest.to('/basket/items').with({ productId: 'blue-mug' })),
            Send.a(PostRequest.to('/basket/items').with({ productId: 'green-mug' })),
            Send.a(PostRequest.to('/checkout')),
            Ensure.that(LastResponse.status(), equals(201)),
            Ensure.that(LastResponse.body<{ total: number }>().total, equals(50)),
        ))
})

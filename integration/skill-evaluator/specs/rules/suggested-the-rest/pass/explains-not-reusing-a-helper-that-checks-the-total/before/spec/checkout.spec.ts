import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { LastResponse, PostRequest, Send } from '@serenity-js/rest'
import { describe, it } from 'mocha'

import { CheckoutAndExpectTotal } from '../src/checkout'
import { Role } from '../src/Role'

describe('Checkout', () => {

    it('charges the price of the products in the basket', () =>
        actorCalled(Role.Customer).attemptsTo(
            Send.a(PostRequest.to('/sessions').with({ email: 'cora@example.com', password: 'correct-horse' })),
            Ensure.that(LastResponse.status(), equals(201)),
            Send.a(PostRequest.to('/basket/items').with({ productId: 'blue-mug' })),
            CheckoutAndExpectTotal(25),
        ))
})

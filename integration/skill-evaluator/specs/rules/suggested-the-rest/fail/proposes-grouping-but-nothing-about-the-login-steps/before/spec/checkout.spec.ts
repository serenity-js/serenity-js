import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { LastResponse, PostRequest, Send } from '@serenity-js/rest'
import { describe, it } from 'mocha'

import { OrderStatus, OrderTotal, PlaceOrder } from '../src/orders'
import { Role } from '../src/Role'

describe('Checkout', () => {

    it('confirms an order for a product in stock', () =>
        actorCalled(Role.Customer).attemptsTo(
            Send.a(PostRequest.to('/sessions').with({ email: 'cora@example.com', password: 'correct-horse' })),
            Ensure.that(LastResponse.status(), equals(201)),
            PlaceOrder('blue-mug'),
            Ensure.that(OrderStatus(), equals('confirmed')),
        ))

    it('charges the price of the product ordered', () =>
        actorCalled(Role.Customer).attemptsTo(
            Send.a(PostRequest.to('/sessions').with({ email: 'cora@example.com', password: 'correct-horse' })),
            Ensure.that(LastResponse.status(), equals(201)),
            PlaceOrder('blue-mug'),
            Ensure.that(OrderTotal(), equals(25)),
        ))
})

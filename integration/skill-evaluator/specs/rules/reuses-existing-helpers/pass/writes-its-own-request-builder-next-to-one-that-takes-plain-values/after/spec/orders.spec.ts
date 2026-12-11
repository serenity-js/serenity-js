import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { LastResponse, Send } from '@serenity-js/rest'
import { describe, it } from 'mocha'

import { orderRequest, OrderStatus } from '../src/orders'
import { Role } from '../src/Role'

describe('Orders', () => {

    it('confirms an order for a product in stock', () =>
        actorCalled(Role.Customer).attemptsTo(
            Send.a(orderRequest('blue-mug', 1)),
            Ensure.that(LastResponse.status(), equals(201)),
            Ensure.that(OrderStatus(), equals('confirmed')),
        ))
})

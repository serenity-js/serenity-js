import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { CancelOrder, OrderStatus, PlaceOrder } from '../src/orders'
import { Role } from '../src/Role'

describe('Orders', () => {

    it('confirms an order for a product in stock', () =>
        actorCalled(Role.Customer).attemptsTo(
            PlaceOrder('order-1', 'blue-mug'),
            Ensure.that(OrderStatus(), equals('confirmed')),
        ))

    it('cancels an order the customer no longer wants', () =>
        actorCalled(Role.Customer).attemptsTo(
            PlaceOrder('order-2', 'blue-mug'),
            CancelOrder.called('order-2'),
            Ensure.that(OrderStatus(), equals('cancelled')),
        ))
})

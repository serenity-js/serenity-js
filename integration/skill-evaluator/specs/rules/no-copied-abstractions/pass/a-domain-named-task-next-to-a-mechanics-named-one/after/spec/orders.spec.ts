import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { ChangeDeliveryAddress, DeliveryPostcode, OrderStatus, PostOrderThenGet } from '../src/orders'
import { Role } from '../src/Role'

describe('Orders', () => {

    it('confirms an order for a product in stock', () =>
        actorCalled(Role.Customer).attemptsTo(
            PostOrderThenGet('blue-mug', 'SW1A 1AA'),
            Ensure.that(OrderStatus(), equals('confirmed')),
        ))

    it('delivers to the address the customer changed to', () =>
        actorCalled(Role.Customer).attemptsTo(
            PostOrderThenGet('blue-mug', 'SW1A 1AA'),
            ChangeDeliveryAddress('EC1A 1BB'),
            Ensure.that(DeliveryPostcode(), equals('EC1A 1BB')),
        ))
})

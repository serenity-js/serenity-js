import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { Basket } from '../src/basket/Basket'
import { Order } from '../src/orders/Order'
import { Role } from '../src/Role'

describe('Checkout', () => {

    it('turns the basket into an order awaiting payment', async () => {
        await actorCalled(Role.Customer).attemptsTo(
            Basket.addProduct('blue-mug'),
            Basket.checkout(),
            Ensure.that(Order.status(), equals('awaiting payment')),
            Ensure.that(Order.total(), equals(12)),
        )
    })
})

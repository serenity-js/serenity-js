import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { Basket } from '../src/basket/Basket'
import { OrderStatus, OrderTotal } from '../src/orders/questions'
import { Role } from '../src/Role'

describe('Checkout', () => {

    it('turns the basket into an order awaiting payment', async () => {
        await actorCalled(Role.Customer).attemptsTo(
            Basket.addProduct('blue-mug'),
            Basket.checkout(),
            Ensure.that(OrderStatus(), equals('awaiting payment')),
            Ensure.that(OrderTotal(), equals(12)),
        )
    })
})

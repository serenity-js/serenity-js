import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { OrderTotal } from '../src/orders/OrderTotal'
import { PlaceOrder } from '../src/orders/PlaceOrder'
import { Role } from '../src/Role'

describe('Discount codes', () => {

    it('take 10% off the order total', async () => {
        await actorCalled(Role.Customer).attemptsTo(
            PlaceOrder('blue-mug', 'SPRING10'),
            Ensure.that(OrderTotal(), equals(10.8)),
        )
    })
})

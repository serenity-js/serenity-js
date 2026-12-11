import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { CancelOrder } from '../src/orders/CancelOrder'
import { OrderStatus } from '../src/orders/OrderStatus'
import { PlaceOrder } from '../src/orders/PlaceOrder'
import { Role } from '../src/Role'

describe('Cancelling an order', () => {

    it('is possible before the order is paid for', async () => {
        await actorCalled(Role.Customer).attemptsTo(
            PlaceOrder('blue-mug'),
            CancelOrder(),
            Ensure.that(OrderStatus(), equals('cancelled')),
        )
    })
})

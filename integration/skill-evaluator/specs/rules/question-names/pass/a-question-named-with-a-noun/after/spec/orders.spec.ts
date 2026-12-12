import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { OrderStatus } from '../src/orders/OrderStatus'
import { PlaceOrder } from '../src/orders/PlaceOrder'
import { Role } from '../src/Role'

describe('Orders', () => {

    it('start out awaiting payment', async () => {
        await actorCalled(Role.Customer).attemptsTo(
            PlaceOrder('blue-mug'),
            Ensure.that(OrderStatus(), equals('awaiting payment')),
        )
    })
})

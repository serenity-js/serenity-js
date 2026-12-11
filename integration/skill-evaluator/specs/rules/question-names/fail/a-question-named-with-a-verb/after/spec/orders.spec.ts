import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { GetOrderStatus } from '../src/orders/GetOrderStatus'
import { PlaceOrder } from '../src/orders/PlaceOrder'
import { Role } from '../src/Role'

describe('Orders', () => {

    it('start out awaiting payment', async () => {
        await actorCalled(Role.Customer).attemptsTo(
            PlaceOrder('blue-mug'),
            Ensure.that(GetOrderStatus(), equals('awaiting payment')),
        )
    })
})

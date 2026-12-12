import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { Orders } from '../src/orders/Orders'
import { Role } from '../src/Role'

describe('Cancelling an order', () => {

    it('is possible before the order is paid for', async () => {
        await actorCalled(Role.Customer).attemptsTo(
            Orders.place('blue-mug'),
            Orders.cancel(),
            Ensure.that(Orders.status(), equals('cancelled')),
        )
    })
})

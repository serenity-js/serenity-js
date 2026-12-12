import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { Orders } from '../src/orders'
import { Role } from '../src/roles'

describe('OrdersApi', () => {

    it('cancels an order that has not shipped yet', async () => {
        await actorCalled(Role.Customer).attemptsTo(
            Orders.place('book-42', 1),
            Orders.cancel(),
            Ensure.that(Orders.status(), equals('cancelled')),
        )
    })
})

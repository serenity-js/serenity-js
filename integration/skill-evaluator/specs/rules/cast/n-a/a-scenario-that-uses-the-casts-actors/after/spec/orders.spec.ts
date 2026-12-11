import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { Orders } from '../src/orders'
import { Role } from '../src/roles'

describe('Orders', () => {

    it('are accepted for products in stock', async () => {
        await actorCalled(Role.Customer).attemptsTo(
            Orders.place('book-42', 1),
            Ensure.that(Orders.status(), equals('accepted')),
        )
    })

    it('are rejected for products out of stock', async () => {
        await actorCalled(Role.Customer).attemptsTo(
            Orders.place('lamp-7', 1),
            Ensure.that(Orders.status(), equals('rejected')),
        )
    })
})

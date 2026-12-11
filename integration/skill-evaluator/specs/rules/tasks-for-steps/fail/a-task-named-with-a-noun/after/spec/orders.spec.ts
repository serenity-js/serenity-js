import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { Order } from '../src/order'
import { Role } from '../src/roles'

describe('Orders', () => {

    it('are charged for every item in them', async () => {
        await actorCalled(Role.Customer).attemptsTo(
            Order.of('book-42', 3),
            Ensure.that(Order.total(), equals(30)),
        )
    })
})

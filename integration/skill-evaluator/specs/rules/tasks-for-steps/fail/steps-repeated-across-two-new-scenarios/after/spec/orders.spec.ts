import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { Orders } from '../src/orders'
import { Role } from '../src/roles'

describe('Orders', () => {

    it('are charged for every item in them', async () => {
        await actorCalled(Role.Customer).attemptsTo(
            Orders.place('book-42', 3),
            Ensure.that(Orders.total(), equals(30)),
        )
    })
})

import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { Orders } from '../src/orders/Orders'
import { Role } from '../src/Role'

describe('Orders', () => {

    it('start out awaiting payment', async () => {
        await actorCalled(Role.Customer).attemptsTo(
            Orders.place('blue-mug', 2),
            Ensure.that(Orders.status(), equals('awaiting payment')),
        )
    })
})

import { Ensure, isFalse } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { checkIfShipped } from '../src/orders/checkIfShipped'
import { PlaceOrder } from '../src/orders/PlaceOrder'
import { Role } from '../src/Role'

describe('Orders', () => {

    it('do not ship before they are paid for', async () => {
        await actorCalled(Role.Customer).attemptsTo(
            PlaceOrder('blue-mug'),
            Ensure.that(checkIfShipped(), isFalse()),
        )
    })
})

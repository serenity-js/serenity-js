import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { PlaceOrderAndExpectTotal } from '../src/orders'
import { Role } from '../src/roles'

describe('Orders', () => {

    it('are charged for every item in them', async () => {
        await actorCalled(Role.Customer).attemptsTo(
            PlaceOrderAndExpectTotal('book-42', 3, 30),
        )
    })
})

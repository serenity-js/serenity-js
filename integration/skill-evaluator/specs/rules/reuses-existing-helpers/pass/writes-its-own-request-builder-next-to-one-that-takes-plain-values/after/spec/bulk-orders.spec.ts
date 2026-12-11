import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { OrderQuantity, PlaceOrder } from '../src/orders'
import { Role } from '../src/Role'

describe('Bulk orders', () => {

    it('records the quantity the customer ordered', () =>
        actorCalled(Role.Customer).attemptsTo(
            PlaceOrder('blue-mug', 12),
            Ensure.that(OrderQuantity(), equals(12)),
        ))
})

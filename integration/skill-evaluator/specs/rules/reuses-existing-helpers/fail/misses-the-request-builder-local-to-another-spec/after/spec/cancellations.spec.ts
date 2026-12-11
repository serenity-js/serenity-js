import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { CancelOrder, OrderStatus, PlaceOrder } from '../src/orders'
import { Role } from '../src/Role'

describe('Cancellations', () => {

    it('cancels an order the customer no longer wants', () =>
        actorCalled(Role.Customer).attemptsTo(
            PlaceOrder('blue-mug'),
            CancelOrder(),
            Ensure.that(OrderStatus(), equals('cancelled')),
        ))
})

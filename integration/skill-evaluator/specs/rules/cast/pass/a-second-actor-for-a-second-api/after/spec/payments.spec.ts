import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { Orders } from '../src/orders'
import { Payments } from '../src/payments'
import { Role } from '../src/roles'

describe('Payments', () => {

    it('are settled once the customer pays for an order', async () => {
        await actorCalled(Role.Customer).attemptsTo(
            Orders.payFor('order-7'),
        )

        await actorCalled(Role.PaymentsClerk).attemptsTo(
            Payments.lookUp('order-7'),
            Ensure.that(Payments.status(), equals('settled')),
        )
    })
})

import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { Orders } from '../src/orders'

const Customer = 'Cora'

describe('Orders', () => {

    it('confirms an order for a product in stock', () =>
        actorCalled(Customer).attemptsTo(
            Orders.place('blue-mug'),
            Ensure.that(Orders.status(), equals('confirmed')),
        ))
})

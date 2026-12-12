import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { PlaceOrderFromFile } from '../src/orders/PlaceOrderFromFile'
import { StatusOfOrderFromFile } from '../src/orders/StatusOfOrderFromFile'
import { Role } from '../src/Role'

describe('Bulk orders', () => {

    it('are accepted from a file dropped in the orders directory', async () => {
        await actorCalled(Role.TradeCustomer).attemptsTo(
            PlaceOrderFromFile('order-1.csv', 'blue-mug,40'),
            Ensure.that(StatusOfOrderFromFile('order-1.csv'), equals('awaiting payment')),
        )
    })
})

import { contain, Ensure } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { OrderExport } from '../src/exports/OrderExport'
import { Role } from '../src/Role'

describe('Order export', () => {

    it('lists the orders placed today', async () => {
        await actorCalled(Role.ShopManager).attemptsTo(
            OrderExport.request(),
            Ensure.that(OrderExport.lines(), contain('ORD-1001,Blue mug,1')),
        )
    })
})

import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { Orders } from '../src/orders'

const WarehouseWorker = 'Marek'

describe('Dispatch', () => {

    it('marks a dispatched order as on its way', () =>
        actorCalled(WarehouseWorker).attemptsTo(
            Orders.dispatch('order-1'),
            Ensure.that(Orders.status(), equals('dispatched')),
        ))
})

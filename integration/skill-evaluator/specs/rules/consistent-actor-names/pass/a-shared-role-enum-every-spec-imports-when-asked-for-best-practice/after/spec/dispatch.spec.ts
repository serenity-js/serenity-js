import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { Orders } from '../src/orders'
import { Role } from '../src/Role'

describe('Dispatch', () => {

    it('marks a dispatched order as on its way', () =>
        actorCalled(Role.WarehouseWorker).attemptsTo(
            Orders.dispatch('order-1'),
            Ensure.that(Orders.status(), equals('dispatched')),
        ))
})

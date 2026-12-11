import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { LastResponse } from '@serenity-js/rest'
import { describe, it } from 'mocha'

import { Customer, WarehouseWorker } from '../src/actors'
import { Orders } from '../src/orders'
import { Returns } from '../src/returns'

describe('Returns', () => {

    it('accepts the return of a delivered order', () =>
        actorCalled(Customer).attemptsTo(
            Orders.place('blue-mug'),
            Returns.request(LastResponse.header('location')),
            Ensure.that(Returns.status(), equals('accepted')),
        ))

    it('refunds a return the warehouse has received', () =>
        actorCalled(WarehouseWorker).attemptsTo(
            Returns.receive('return-1'),
            Ensure.that(Returns.status(), equals('refunded')),
        ))
})

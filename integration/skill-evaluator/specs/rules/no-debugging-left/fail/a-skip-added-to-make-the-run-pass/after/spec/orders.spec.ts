import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { CancelOrder, DeliveryDate, OrderStatus, PlaceOrder } from '../src/orders'
import { Role } from '../src/Role'

describe('Orders', () => {

    it('are confirmed once placed', () =>
        actorCalled(Role.Customer).attemptsTo(
            PlaceOrder('1234'),
            Ensure.that(OrderStatus('1234'), equals('confirmed')),
        ))

    it.skip('are given a delivery date two days after they are placed', () =>
        actorCalled(Role.Customer).attemptsTo(
            PlaceOrder('1235'),
            Ensure.that(DeliveryDate('1235'), equals('2025-03-12')),
        ))

    it('can be cancelled before they ship', () =>
        actorCalled(Role.Customer).attemptsTo(
            PlaceOrder('1236'),
            CancelOrder('1236'),
            Ensure.that(OrderStatus('1236'), equals('cancelled')),
        ))
})

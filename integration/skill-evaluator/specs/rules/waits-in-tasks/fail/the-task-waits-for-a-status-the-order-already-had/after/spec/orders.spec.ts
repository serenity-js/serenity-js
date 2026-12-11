import 'mocha';

import { Ensure, equals } from '@serenity-js/assertions';
import { actorCalled } from '@serenity-js/core';

import { DispatchOrder, OrderStatus, PlaceOrder } from '../src/orders';

describe('Orders', () => {

    it('are confirmed by the warehouse once placed', () =>
        actorCalled('Olivia').attemptsTo(
            PlaceOrder('1234'),
            Ensure.that(OrderStatus('1234'), equals('confirmed')),
        ));

    it('ship once the warehouse dispatches them', () =>
        actorCalled('Olivia').attemptsTo(
            PlaceOrder('1234'),
            DispatchOrder('1234'),
            Ensure.eventually(OrderStatus('1234'), equals('shipped')),
        ));
});

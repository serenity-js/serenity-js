import 'mocha';

import { Ensure, equals } from '@serenity-js/assertions';
import { actorCalled, Log } from '@serenity-js/core';

import { CancelOrder, OrderStatus, PlaceOrder } from '../src/orders';

describe('Orders', () => {

    it('are confirmed once placed', () =>
        actorCalled('Olivia').attemptsTo(
            PlaceOrder('1234'),
            Ensure.that(OrderStatus('1234'), equals('confirmed')),
        ));

    it('can be cancelled before they ship', () =>
        actorCalled('Olivia').attemptsTo(
            PlaceOrder('1234'),
            CancelOrder('1234'),
            Log.the(OrderStatus('1234')),
            Ensure.that(OrderStatus('1234'), equals('cancelled')),
        ));
});

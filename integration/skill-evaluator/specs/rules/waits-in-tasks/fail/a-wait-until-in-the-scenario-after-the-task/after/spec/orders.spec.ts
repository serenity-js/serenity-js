import 'mocha';

import { Ensure, equals } from '@serenity-js/assertions';
import { actorCalled, Wait } from '@serenity-js/core';

import { OrderStatus, PlaceOrder } from '../src/orders';

describe('Orders', () => {

    it('are confirmed by the warehouse once placed', () =>
        actorCalled('Olivia').attemptsTo(
            PlaceOrder('1234'),
            Wait.until(OrderStatus('1234'), equals('confirmed')),
            Ensure.that(OrderStatus('1234'), equals('confirmed')),
        ));
});

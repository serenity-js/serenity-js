import 'mocha';

import { Ensure, equals } from '@serenity-js/assertions';
import { actorCalled } from '@serenity-js/core';

import { OrderStatus, PlaceOrder } from '../src/orders';
import { Role } from '../src/Role';

describe('Orders', () => {

    it('are confirmed by the warehouse once placed', () =>
        actorCalled(Role.Customer).attemptsTo(
            PlaceOrder('1234'),
            Ensure.that(OrderStatus('1234'), equals('confirmed')),
        ));
});

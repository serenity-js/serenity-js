import 'mocha';

import { Ensure, equals } from '@serenity-js/assertions';
import { actorCalled } from '@serenity-js/core';
import * as fs from 'fs';
import * as path from 'path';

import { OrderStatus, OrderTotal, PlaceOrder, PlaceOrderFor } from '../src/orders';

const basketWithThreeItems = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'fixtures', 'basket-with-three-items.json'), 'utf8'),
);

describe('Orders', () => {

    it('are confirmed once placed', () =>
        actorCalled('Olivia').attemptsTo(
            PlaceOrder('1234'),
            Ensure.that(OrderStatus('1234'), equals('confirmed')),
        ));

    it('charge the total of every item in the basket', () =>
        actorCalled('Olivia').attemptsTo(
            PlaceOrderFor('1235', basketWithThreeItems),
            Ensure.that(OrderTotal('1235'), equals(68)),
        ));
});

import 'mocha';

import { Ensure, equals } from '@serenity-js/assertions';
import { actorCalled } from '@serenity-js/core';

import { AddToBasket, ApplyDiscountCode, BasketTotal } from '../src/basket';

describe('Basket', () => {

    it('adds up the prices of its items', () =>
        actorCalled('Olivia').attemptsTo(
            AddToBasket('tea-pot', 2),
            Ensure.that(BasketTotal(), equals(50)),
        ));

    it('takes 10% off the total with the discount code SPRING10', () =>
        actorCalled('Olivia').attemptsTo(
            AddToBasket('tea-pot', 2),
            ApplyDiscountCode('SPRING10'),
            Ensure.that(BasketTotal(), equals(45)),
        ));
});

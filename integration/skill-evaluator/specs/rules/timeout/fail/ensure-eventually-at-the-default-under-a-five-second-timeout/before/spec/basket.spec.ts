import 'mocha';

import { Ensure, equals } from '@serenity-js/assertions';
import { actorCalled } from '@serenity-js/core';

import { AddToBasket, BasketTotal } from '../src/basket';

describe('Basket', () => {

    it('adds up the prices of its items', () =>
        actorCalled('Olivia').attemptsTo(
            AddToBasket('tea-pot', 2),
            Ensure.that(BasketTotal(), equals(50)),
        ));
});

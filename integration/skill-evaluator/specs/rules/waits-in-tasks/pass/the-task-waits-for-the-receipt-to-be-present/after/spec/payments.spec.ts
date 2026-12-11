import 'mocha';

import { Ensure, equals } from '@serenity-js/assertions';
import { actorCalled } from '@serenity-js/core';

import { AddToBasket } from '../src/basket';
import { PayForBasket, Receipt } from '../src/payments';
import { Role } from '../src/Role';

describe('Payments', () => {

    it('issue a receipt for the total of the basket', () =>
        actorCalled(Role.Customer).attemptsTo(
            AddToBasket('tea-pot', 2),
            PayForBasket('visa-0042'),
            Ensure.that(Receipt().total, equals(50)),
        ));
});

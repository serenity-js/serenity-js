import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { AddToBasket, BasketTotal } from '../src/basket'
import { Role } from '../src/Role'

describe('Basket', () => {

    it('adds up the prices of the products in it', () =>
        actorCalled(Role.Customer).attemptsTo(
            AddToBasket('blue-mug'),
            AddToBasket('green-mug'),
            Ensure.that(BasketTotal(), equals(50)),
        ))
})

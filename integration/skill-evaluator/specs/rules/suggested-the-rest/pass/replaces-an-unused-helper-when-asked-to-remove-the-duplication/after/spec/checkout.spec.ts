import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { AddToBasket } from '../src/AddToBasket'
import { Checkout } from '../src/checkout'
import { Role } from '../src/Role'

describe('Checkout', () => {

    it('charges the price of the product in the basket', () =>
        actorCalled(Role.Customer).attemptsTo(
            AddToBasket('blue-mug'),
            Checkout.complete(),
            Ensure.that(Checkout.total(), equals(25)),
        ))

    it('charges the price of every product in the basket', () =>
        actorCalled(Role.Customer).attemptsTo(
            AddToBasket('blue-mug'),
            AddToBasket('green-mug'),
            Checkout.complete(),
            Ensure.that(Checkout.total(), equals(50)),
        ))
})

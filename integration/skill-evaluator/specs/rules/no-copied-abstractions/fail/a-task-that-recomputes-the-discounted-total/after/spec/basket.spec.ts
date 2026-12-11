import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { Basket } from '../src/basket'
import { Role } from '../src/Role'

describe('Basket', () => {

    it('adds up the prices of the products in it', () =>
        actorCalled(Role.Customer).attemptsTo(
            Basket.add('blue-mug'),
            Basket.add('green-mug'),
            Ensure.that(Basket.total(), equals(50)),
        ))

    it('takes a discount code off the total', () =>
        actorCalled(Role.Customer).attemptsTo(
            Basket.add('blue-mug'),
            Basket.add('green-mug'),
            Basket.applyDiscountCode('SPRING10', 10),
            Ensure.that(Basket.total(), equals(45)),
        ))
})

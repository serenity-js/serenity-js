import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { Basket } from '../src/basket'
import { Checkout } from '../src/checkout'
import { Role } from '../src/Role'

describe('Discount codes', () => {

    it('takes a discount code off the order total', () =>
        actorCalled(Role.Customer).attemptsTo(
            Basket.add('blue-mug'),
            Basket.add('green-mug'),
            Checkout.applyDiscountCode('SPRING10'),
            Checkout.complete(),
            Ensure.that(Checkout.total(), equals(45)),
        ))
})

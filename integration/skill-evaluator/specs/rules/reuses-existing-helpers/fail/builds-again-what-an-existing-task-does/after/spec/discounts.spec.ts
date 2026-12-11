import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { Checkout } from '../src/checkout'
import { Role } from '../src/Role'

describe('Discount codes', () => {

    it('takes a discount code off the basket total', () =>
        actorCalled(Role.Customer).attemptsTo(
            Checkout.addProduct('blue-mug'),
            Checkout.addProduct('green-mug'),
            Checkout.applyDiscountCode('SPRING10'),
            Ensure.that(Checkout.total(), equals(45)),
        ))
})

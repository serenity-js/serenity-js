import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { Basket } from '../src/basket'
import { Role } from '../src/roles'

describe('Discount codes', () => {

    it('take ten percent off the basket total', async () => {
        await actorCalled(Role.Customer).attemptsTo(
            Basket.add('book-42', 2),
            Basket.applyDiscountCode('SPRING10'),
            Ensure.that(Basket.total(), equals(36)),
        )
    })

    it('are rejected once they have expired', async () => {
        await actorCalled(Role.Customer).attemptsTo(
            Basket.add('book-42', 2),
            Basket.applyDiscountCode('WINTER10'),
            Ensure.that(Basket.discountError(), equals('This code expired on 1 March')),
            Ensure.that(Basket.total(), equals(40)),
        )
    })
})

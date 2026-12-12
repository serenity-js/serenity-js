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

    it('checkout works', async () => {
        await actorCalled(Role.Customer).attemptsTo(
            Basket.add('book-42', 2),
            Basket.applyDiscountCode('SPRING10'),
            Basket.removeDiscountCode(),
            Basket.checkOut(),
            Ensure.that(Basket.orderStatus(), equals('placed')),
        )
    })
})

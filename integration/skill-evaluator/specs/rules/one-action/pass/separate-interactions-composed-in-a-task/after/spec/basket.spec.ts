import { contain, Ensure } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { Role } from '../src/Role'
import { BasketItems } from '../src/shop/questions'
import { ReturnToBasket } from '../src/shop/tasks'

describe('Basket', () => {

    it('keeps the items a returning customer left in it', async () => {
        await actorCalled(Role.ReturningCustomer).attemptsTo(
            ReturnToBasket('returning-customer', 'correct-horse'),
            Ensure.that(BasketItems(), contain('Blue mug')),
        )
    })
})

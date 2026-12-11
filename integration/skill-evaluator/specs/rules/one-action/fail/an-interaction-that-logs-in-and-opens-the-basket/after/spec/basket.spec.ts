import { contain, Ensure } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { Role } from '../src/Role'
import { LogInAndOpenBasket } from '../src/shop/interactions'
import { BasketItems } from '../src/shop/questions'

describe('Basket', () => {

    it('keeps the items a returning customer left in it', async () => {
        await actorCalled(Role.ReturningCustomer).attemptsTo(
            LogInAndOpenBasket('returning-customer', 'correct-horse'),
            Ensure.that(BasketItems(), contain('Blue mug')),
        )
    })
})

import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { Basket } from '../src/basket/Basket'
import { DeliveryEstimate } from '../src/delivery/DeliveryEstimate'
import { Role } from '../src/Role'

describe('Delivery', () => {

    it('takes two working days for products in stock', async () => {
        await actorCalled(Role.Customer).attemptsTo(
            Basket.addProduct('blue-mug'),
            Basket.checkout(),
            Ensure.that(DeliveryEstimate(), equals('2 working days')),
        )
    })
})

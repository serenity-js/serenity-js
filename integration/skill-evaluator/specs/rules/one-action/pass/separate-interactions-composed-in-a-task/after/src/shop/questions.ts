import { Question } from '@serenity-js/core'

import { UseShopApp } from './UseShopApp'

export const BasketItems = () =>
    Question.about('the items in the basket', actor =>
        UseShopApp.as(actor).basketItems()
    )

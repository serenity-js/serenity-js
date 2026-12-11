import { Question } from '@serenity-js/core'
import { browser } from '@wdio/globals'

export const BasketTotal = () =>
    Question.about('the basket total', async () => {
        const text = await browser.$('[data-test="basket-total"]').getText()

        return Number(text.replace('£', ''))
    })

import { Answerable, Interaction, Question, the } from '@serenity-js/core'

import { CallShopApi } from './CallShopApi'

export const Basket = {
    applyDiscountCode: (code: Answerable<string>) =>
        Interaction.where(the`#actor applies discount code ${ code }`, async actor => {
            const discountCode = await actor.answer(code)
            await CallShopApi.as(actor).post('/basket/discounts', { code: discountCode })
        }),

    total: () =>
        Question.about('the basket total', actor =>
            CallShopApi.as(actor).lastResponse<{ total: number }>().total
        ),
}

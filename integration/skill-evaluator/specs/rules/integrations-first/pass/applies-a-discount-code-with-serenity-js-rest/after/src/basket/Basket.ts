import { Ensure, equals } from '@serenity-js/assertions'
import { Answerable, Question, Task, the } from '@serenity-js/core'
import { LastResponse, PostRequest, Send } from '@serenity-js/rest'

interface BasketResponse {
    total: number
}

export const Basket = {
    applyDiscountCode: (code: Answerable<string>) =>
        Task.where(the`#actor applies discount code ${ code }`,
            Send.a(PostRequest.to('/basket/discounts').with(Question.fromObject({ code }))),
            Ensure.that(LastResponse.status(), equals(201)),
        ),

    total: () =>
        LastResponse.body<BasketResponse>().total.describedAs('the basket total'),
}

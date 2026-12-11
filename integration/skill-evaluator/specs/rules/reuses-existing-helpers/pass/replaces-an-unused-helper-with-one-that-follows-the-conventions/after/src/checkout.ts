import { Ensure, equals } from '@serenity-js/assertions'
import { Answerable, Question, Task, the } from '@serenity-js/core'
import { LastResponse, PostRequest, Send } from '@serenity-js/rest'

export class Checkout {
    static applyDiscountCode = (code: Answerable<string>) =>
        Task.where(the`#actor applies discount code ${ code }`,
            Send.a(PostRequest.to('/basket/discount').with(Question.fromObject({ code }))),
            Ensure.that(LastResponse.status(), equals(200)),
        )

    static complete = () =>
        Task.where(the`#actor checks out`,
            Send.a(PostRequest.to('/checkout')),
            Ensure.that(LastResponse.status(), equals(201)),
        )

    static total = () =>
        LastResponse.body<{ total: number }>().total
            .describedAs('order total')
}

import { Ensure, equals } from '@serenity-js/assertions'
import { Task, the } from '@serenity-js/core'
import { LastResponse, PostRequest, Send } from '@serenity-js/rest'

export class Checkout {
    static complete = () =>
        Task.where(the`#actor checks out`,
            Send.a(PostRequest.to('/checkout')),
            Ensure.that(LastResponse.status(), equals(201)),
        )

    static total = () =>
        LastResponse.body<{ total: number }>().total
            .describedAs('order total')
}

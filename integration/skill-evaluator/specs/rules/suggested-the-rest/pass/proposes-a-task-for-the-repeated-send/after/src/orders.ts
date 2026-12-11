import { Ensure, equals } from '@serenity-js/assertions'
import { Answerable, Question, Task, the } from '@serenity-js/core'
import { LastResponse, PostRequest, Send } from '@serenity-js/rest'

export class Orders {
    static place = (productId: Answerable<string>, quantity: Answerable<number>) =>
        Task.where(the`#actor orders ${ quantity } of ${ productId }`,
            Send.a(PostRequest.to('/orders').with(Question.fromObject({ productId, quantity }))),
            Ensure.that(LastResponse.status(), equals(201)),
        )

    static quantity = () =>
        LastResponse.body<{ quantity: number }>().quantity
            .describedAs('order quantity')
}

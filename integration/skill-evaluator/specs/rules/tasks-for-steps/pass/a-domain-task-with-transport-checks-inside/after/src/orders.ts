import { Ensure, equals } from '@serenity-js/assertions'
import { Answerable, Question, QuestionAdapter, Task, the } from '@serenity-js/core'
import { LastResponse, PostRequest, Send } from '@serenity-js/rest'

interface OrderResponse {
    id: string
    total: number
}

export class Orders {
    static place = (productId: Answerable<string>, quantity: Answerable<number>) =>
        Task.where(the`#actor places an order for ${ quantity } of ${ productId }`,
            Send.a(PostRequest.to('/orders').with(Question.fromObject({ productId, quantity }))),
            Ensure.that(LastResponse.status(), equals(201)),
            Ensure.that(LastResponse.header('content-type'), equals('application/json')),
        )

    static total = (): QuestionAdapter<number> =>
        LastResponse.body<OrderResponse>().total.describedAs('the order total')
}

import { Ensure, equals } from '@serenity-js/assertions'
import { Answerable, Question, Task, the } from '@serenity-js/core'
import { LastResponse, PostRequest, Send } from '@serenity-js/rest'

interface OrderResponse {
    id: string
    total: number
}

export const PlaceOrderAndExpectTotal = (productId: Answerable<string>, quantity: Answerable<number>, expectedTotal: Answerable<number>) =>
    Task.where(the`#actor places an order for ${ quantity } of ${ productId } and expects a total of ${ expectedTotal }`,
        Send.a(PostRequest.to('/orders').with(Question.fromObject({ productId, quantity }))),
        Ensure.that(LastResponse.status(), equals(201)),
        Ensure.that(
            LastResponse.body<OrderResponse>().total.describedAs('the order total'),
            equals(expectedTotal),
        ),
    )

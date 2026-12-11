import { Ensure, equals } from '@serenity-js/assertions'
import { Answerable, Question, Task, the } from '@serenity-js/core'
import { DeleteRequest, LastResponse, PostRequest, Send } from '@serenity-js/rest'

interface OrderResponse {
    id: string
    status: string
}

export const Orders = {
    place: (productId: Answerable<string>) =>
        Task.where(the`#actor orders ${ productId }`,
            Send.a(PostRequest.to('/orders').with(Question.fromObject({ productId }))),
            Ensure.that(LastResponse.status(), equals(201)),
        ),

    cancel: () =>
        Task.where(the`#actor cancels the order`,
            Send.a(DeleteRequest.to(LastResponse.body<OrderResponse>().id.as(id => `/orders/${ id }`))),
            Ensure.that(LastResponse.status(), equals(200)),
        ),

    status: () =>
        LastResponse.body<OrderResponse>().status.describedAs('the order status'),
}

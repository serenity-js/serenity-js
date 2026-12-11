import { Ensure, equals } from '@serenity-js/assertions'
import { Answerable, Task, the } from '@serenity-js/core'
import { LastResponse, PostRequest, Send } from '@serenity-js/rest'

interface OrderResponse {
    status: string
}

export const Orders = {
    place: (productId: Answerable<string>, quantity: Answerable<number>) =>
        Task.where(the`#actor orders ${ quantity } of ${ productId }`,
            Send.a(PostRequest.to('/orders').with({ items: [ { productId, quantity } ] })),
            Ensure.that(LastResponse.status(), equals(201)),
        ),

    status: () =>
        LastResponse.body<OrderResponse>().status.describedAs('the order status'),
}

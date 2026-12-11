import { Ensure, equals } from '@serenity-js/assertions'
import { Answerable, q, Question, Task, the } from '@serenity-js/core'
import { LastResponse, PutRequest, Send } from '@serenity-js/rest'

interface Order {
    reference: string;
    productId: string;
    status: string;
}

export const PlaceOrder = (reference: Answerable<string>, productId: Answerable<string>) =>
    Task.where(the`#actor places order ${ reference } for ${ productId }`,
        Send.a(PutRequest.to(q`/orders/${ reference }`).with(Question.fromObject({ productId }))),
        Ensure.that(LastResponse.status(), equals(201)),
    )

export const OrderStatus = () =>
    LastResponse.body<Order>().status
        .describedAs('order status')

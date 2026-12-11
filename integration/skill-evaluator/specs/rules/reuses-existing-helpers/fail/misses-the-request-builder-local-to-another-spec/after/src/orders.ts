import { Ensure, equals } from '@serenity-js/assertions'
import { Answerable, Question, Task, the } from '@serenity-js/core'
import { DeleteRequest, LastResponse, PostRequest, Send } from '@serenity-js/rest'

interface Order {
    status: string;
    total: number;
}

const NewOrderRequest = (productId: Answerable<string>) =>
    PostRequest.to('/orders').with(Question.fromObject({ productId }))

export const PlaceOrder = (productId: Answerable<string>) =>
    Task.where(the`#actor places an order for ${ productId }`,
        Send.a(NewOrderRequest(productId)),
        Ensure.that(LastResponse.status(), equals(201)),
    )

export const CancelOrder = () =>
    Task.where(the`#actor cancels their order`,
        Send.a(DeleteRequest.to(LastResponse.header('location'))),
        Ensure.that(LastResponse.status(), equals(200)),
    )

export const OrderStatus = () =>
    LastResponse.body<Order>().status
        .describedAs('order status')

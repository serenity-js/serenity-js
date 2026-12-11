import { Ensure, equals } from '@serenity-js/assertions'
import { Task, the } from '@serenity-js/core'
import { LastResponse, PostRequest, Send } from '@serenity-js/rest'

interface Order {
    status: string;
    total: number;
}

export const PlaceOrderAndCheck = (productId: string, total: number) =>
    Task.where(the`#actor places an order for ${ productId } and checks its total is ${ total }`,
        Send.a(PostRequest.to('/orders').with({ productId })),
        Ensure.that(LastResponse.body<Order>().total, equals(total)),
    )

export const OrderStatus = () =>
    LastResponse.body<Order>().status
        .describedAs('order status')

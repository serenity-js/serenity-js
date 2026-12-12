import { Ensure, equals } from '@serenity-js/assertions'
import { Answerable, Question, Task, the } from '@serenity-js/core'
import { LastResponse, PostRequest, Send } from '@serenity-js/rest'

interface Order {
    status: string;
    total: number;
}

export const PlaceOrder = (productId: Answerable<string>) =>
    Task.where(the`#actor places an order for ${ productId }`,
        Send.a(PostRequest.to('/orders').with(Question.fromObject({ productId }))),
        Ensure.that(LastResponse.status(), equals(201)),
    )

export const OrderStatus = () =>
    LastResponse.body<Order>().status
        .describedAs('order status')

export const OrderTotal = () =>
    LastResponse.body<Order>().total
        .describedAs('order total')

export const PayWithGiftCard = (code: Answerable<string>) =>
    Task.where(the`#actor pays with gift card ${ code }`,
        Send.a(PostRequest.to(LastResponse.header('location')).with(Question.fromObject({ giftCard: code }))),
        Ensure.that(LastResponse.status(), equals(200)),
    )

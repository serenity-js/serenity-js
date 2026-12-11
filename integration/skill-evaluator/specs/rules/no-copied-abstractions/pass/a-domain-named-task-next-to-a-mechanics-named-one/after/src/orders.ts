import { Answerable, Question, Task, the } from '@serenity-js/core'
import { GetRequest, LastResponse, PostRequest, PutRequest, Send } from '@serenity-js/rest'

interface Order {
    href: string;
    status: string;
    postcode: string;
}

export const PostOrderThenGet = (productId: Answerable<string>, postcode: Answerable<string>) =>
    Task.where(the`#actor posts an order for ${ productId } then gets it`,
        Send.a(PostRequest.to('/orders').with(Question.fromObject({ productId, postcode }))),
        Send.a(GetRequest.to(LastResponse.header('location'))),
    )

export const OrderStatus = () =>
    LastResponse.body<Order>().status
        .describedAs('order status')

export const DeliveryPostcode = () =>
    LastResponse.body<Order>().postcode
        .describedAs('delivery postcode')

export const ChangeDeliveryAddress = (postcode: Answerable<string>) =>
    Task.where(the`#actor changes the delivery address of their order to ${ postcode }`,
        Send.a(PutRequest.to(LastResponse.body<Order>().href).with(Question.fromObject({ postcode }))),
        Send.a(GetRequest.to(LastResponse.body<Order>().href)),
    )

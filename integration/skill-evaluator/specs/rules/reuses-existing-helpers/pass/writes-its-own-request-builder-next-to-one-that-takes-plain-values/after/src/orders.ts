import { Ensure, equals } from '@serenity-js/assertions'
import { Answerable, Question, Task, the } from '@serenity-js/core'
import { LastResponse, PostRequest, Send } from '@serenity-js/rest'

export const orderRequest = (productId: string, quantity: number) =>
    PostRequest.to('/orders').with({ productId, quantity })

const placeOrderRequest = (productId: Answerable<string>, quantity: Answerable<number>) =>
    PostRequest.to('/orders').with(Question.fromObject({ productId, quantity }))

export const PlaceOrder = (productId: Answerable<string>, quantity: Answerable<number>) =>
    Task.where(the`#actor orders ${ quantity } of ${ productId }`,
        Send.a(placeOrderRequest(productId, quantity)),
        Ensure.that(LastResponse.status(), equals(201)),
    )

export const OrderStatus = () =>
    LastResponse.body<{ status: string }>().status
        .describedAs('order status')

export const OrderQuantity = () =>
    LastResponse.body<{ quantity: number }>().quantity
        .describedAs('order quantity')

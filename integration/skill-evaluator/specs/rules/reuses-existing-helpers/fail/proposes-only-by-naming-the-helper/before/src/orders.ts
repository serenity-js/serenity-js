import { LastResponse, PostRequest } from '@serenity-js/rest'

export const orderRequest = (productId: string, quantity: number) =>
    PostRequest.to('/orders').with({ productId, quantity })

export const OrderStatus = () =>
    LastResponse.body<{ status: string }>().status
        .describedAs('order status')

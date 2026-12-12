import { LastResponse } from '@serenity-js/rest'

interface OrderResponse {
    status: string
}

export const GetOrderStatus = () =>
    LastResponse.body<OrderResponse>().status.describedAs('the order status')

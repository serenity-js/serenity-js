import { LastResponse } from '@serenity-js/rest'

interface OrderResponse {
    status: string
}

export const OrderStatus = () =>
    LastResponse.body<OrderResponse>().status.describedAs('the order status')

import { LastResponse } from '@serenity-js/rest'

interface OrderResponse {
    id: string
    status: string
    total: number
}

export const OrderStatus = () =>
    LastResponse.body<OrderResponse>().status.describedAs('the order status')

export const OrderTotal = () =>
    LastResponse.body<OrderResponse>().total.describedAs('the order total')

import { LastResponse } from '@serenity-js/rest'

interface OrderResponse {
    id: string
    status: string
    total: number
}

export const Order = {
    status: () =>
        LastResponse.body<OrderResponse>().status.describedAs('the order status'),

    total: () =>
        LastResponse.body<OrderResponse>().total.describedAs('the order total'),
}

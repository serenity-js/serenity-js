import { LastResponse } from '@serenity-js/rest'

interface CheckoutResponse {
    deliveryEstimate: string
}

export const DeliveryEstimate = () =>
    LastResponse.body<CheckoutResponse>().deliveryEstimate.describedAs('the delivery estimate')

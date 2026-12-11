import { LastResponse } from '@serenity-js/rest'

export const OrderTotal = () =>
    LastResponse.body<{ total: number }>().total.describedAs('the order total')

import { LastResponse } from '@serenity-js/rest'

interface BasketResponse {
    items: string[];
    total: number;
}

export const BasketItems = () =>
    LastResponse.body<BasketResponse>().items
        .describedAs('basket items')

export const BasketTotal = () =>
    LastResponse.body<BasketResponse>().total
        .describedAs('basket total')

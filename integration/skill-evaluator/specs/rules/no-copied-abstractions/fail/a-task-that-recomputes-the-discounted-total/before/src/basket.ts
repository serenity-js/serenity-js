import { Ensure, equals } from '@serenity-js/assertions'
import { Answerable, Question, Task, the } from '@serenity-js/core'
import { CallAnApi, LastResponse, PostRequest, Send } from '@serenity-js/rest'

interface BasketResponse {
    subtotal: number;
    total: number;
    discount?: { code: string, amount: number };
}

const currentBasket = () =>
    Question.about('current basket', async actor => {
        const response = await CallAnApi.as(actor).request({ method: 'GET', url: '/basket' })
        return response.data as BasketResponse
    })

export class Basket {
    static add = (productId: Answerable<string>) =>
        Task.where(the`#actor adds ${ productId } to their basket`,
            Send.a(PostRequest.to('/basket/items').with(Question.fromObject({ productId }))),
            Ensure.that(LastResponse.status(), equals(201)),
        )

    static subtotal = () =>
        currentBasket().subtotal
            .describedAs('basket subtotal')

    static total = () =>
        currentBasket().total
            .describedAs('basket total')
}

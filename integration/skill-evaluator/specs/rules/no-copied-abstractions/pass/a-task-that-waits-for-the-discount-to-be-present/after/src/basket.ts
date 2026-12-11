import { Ensure, equals, isPresent } from '@serenity-js/assertions'
import { Answerable, Question, Task, the, Wait } from '@serenity-js/core'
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

    static discount = () =>
        currentBasket().discount
            .describedAs('basket discount')

    static applyDiscountCode = (code: Answerable<string>) =>
        Task.where(the`#actor applies discount code ${ code }`,
            Send.a(PostRequest.to('/basket/discount').with(Question.fromObject({ code }))),
            Ensure.that(LastResponse.status(), equals(202)),
            Wait.until(Basket.discount(), isPresent()),
        )
}

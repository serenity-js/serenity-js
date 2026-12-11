import { Ensure, equals } from '@serenity-js/assertions'
import { Answerable, Question, QuestionAdapter, Task, the } from '@serenity-js/core'
import { LastResponse, PostRequest, Send } from '@serenity-js/rest'

interface OrderResponse {
    id: string
    total: number
}

// the shop's price list, as its pricing service defines it
const PRICES: Record<string, number> = {
    'book-42': 10,
    'lamp-7': 25,
}

const ExpectedTotal = (productId: Answerable<string>, quantity: Answerable<number>) =>
    Question.about('the expected total', async actor => {
        const product = await actor.answer(productId)
        const items = await actor.answer(quantity)
        return PRICES[product] * items
    })

export class Orders {
    static place = (productId: Answerable<string>, quantity: Answerable<number>) =>
        Task.where(the`#actor places an order for ${ quantity } of ${ productId }`,
            Send.a(PostRequest.to('/orders').with(Question.fromObject({ productId, quantity }))),
            Ensure.that(LastResponse.status(), equals(201)),
            Ensure.that(Orders.total(), equals(ExpectedTotal(productId, quantity))),
        )

    static total = (): QuestionAdapter<number> =>
        LastResponse.body<OrderResponse>().total.describedAs('the order total')
}

import { Ensure, equals } from '@serenity-js/assertions'
import { Answerable, Question, Task, the } from '@serenity-js/core'
import { LastResponse, PostRequest, Send } from '@serenity-js/rest'

interface OrderRequest {
    items: Array<{ productId: string, quantity: number }>
}

const OrderOf = (productId: Answerable<string>, quantity: Answerable<number>) =>
    Question.about<OrderRequest>('the order', async actor => {
        const id = await actor.answer(productId)
        const count = await actor.answer(quantity)

        return { items: [ { productId: id, quantity: count } ] }
    })

export const PlaceOrder = (productId: Answerable<string>, quantity: Answerable<number>) =>
    Task.where(the`#actor orders ${ quantity } of ${ productId }`,
        Send.a(PostRequest.to('/orders').with(OrderOf(productId, quantity))),
        Ensure.that(LastResponse.status(), equals(201)),
    )

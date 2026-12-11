import { Question } from '@serenity-js/core'
import { LastResponse } from '@serenity-js/rest'

interface OrderResponse {
    status: string
}

export const checkIfShipped = () =>
    Question.about<boolean>('whether the order has shipped', async actor => {
        const order = await actor.answer(LastResponse.body<OrderResponse>())
        return order.status === 'shipped'
    })

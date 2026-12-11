import { Ensure, equals } from '@serenity-js/assertions'
import { Answerable, Question, Task, the } from '@serenity-js/core'
import { LastResponse, PostRequest, Send } from '@serenity-js/rest'

export const AddToBasket = (productId: Answerable<string>) =>
    Task.where(the`#actor adds ${ productId } to their basket`,
        Send.a(PostRequest.to('/basket/items').with(Question.fromObject({ productId }))),
        Ensure.that(LastResponse.status(), equals(201)),
    )

export const BasketTotal = () =>
    LastResponse.body<{ total: number }>().total
        .describedAs('basket total')

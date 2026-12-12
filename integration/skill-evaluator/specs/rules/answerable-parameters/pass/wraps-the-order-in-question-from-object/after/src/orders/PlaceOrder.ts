import { Ensure, equals } from '@serenity-js/assertions'
import { Answerable, Question, Task, the } from '@serenity-js/core'
import { LastResponse, PostRequest, Send } from '@serenity-js/rest'

export const PlaceOrder = (productId: Answerable<string>, quantity: Answerable<number>) =>
    Task.where(the`#actor orders ${ quantity } of ${ productId }`,
        Send.a(PostRequest.to('/orders').with(Question.fromObject({ items: [ { productId, quantity } ] }))),
        Ensure.that(LastResponse.status(), equals(201)),
    )

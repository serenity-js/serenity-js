import { Ensure, equals } from '@serenity-js/assertions'
import { Answerable, Question, Task, the } from '@serenity-js/core'
import { LastResponse, PostRequest, Send } from '@serenity-js/rest'

export const PlaceOrderAndExpectTotal = (productId: Answerable<string>, total: Answerable<number>) =>
    Task.where(the`#actor orders ${ productId } and expects to pay ${ total }`,
        Send.a(PostRequest.to('/orders').with(Question.fromObject({ productId }))),
        Ensure.that(LastResponse.status(), equals(201)),
        Ensure.that(LastResponse.body<{ total: number }>().total, equals(total)),
    )

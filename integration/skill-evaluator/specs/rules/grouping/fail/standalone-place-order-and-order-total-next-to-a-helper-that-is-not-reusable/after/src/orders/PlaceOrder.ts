import { Ensure, equals } from '@serenity-js/assertions'
import { Answerable, Question, Task, the } from '@serenity-js/core'
import { LastResponse, PostRequest, Send } from '@serenity-js/rest'

export const PlaceOrder = (productId: Answerable<string>, discountCode: Answerable<string>) =>
    Task.where(the`#actor orders ${ productId } with discount code ${ discountCode }`,
        Send.a(PostRequest.to('/orders').with(Question.fromObject({ productId, discountCode }))),
        Ensure.that(LastResponse.status(), equals(201)),
    )

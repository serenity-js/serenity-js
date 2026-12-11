import { Ensure, equals } from '@serenity-js/assertions'
import { Answerable, Question, Task, the } from '@serenity-js/core'
import { LastResponse, PostRequest, Send } from '@serenity-js/rest'

export const Order = {
    of: (productId: Answerable<string>) =>
        Task.where(the`#actor orders ${ productId }`,
            Send.a(PostRequest.to('/orders').with(Question.fromObject({ productId }))),
            Ensure.that(LastResponse.status(), equals(201)),
        ),
}

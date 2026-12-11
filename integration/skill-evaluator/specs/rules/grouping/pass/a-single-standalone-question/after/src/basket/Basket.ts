import { Ensure, equals } from '@serenity-js/assertions'
import { Answerable, Question, Task, the } from '@serenity-js/core'
import { LastResponse, PostRequest, Send } from '@serenity-js/rest'

export const Basket = {
    addProduct: (productId: Answerable<string>) =>
        Task.where(the`#actor adds ${ productId } to the basket`,
            Send.a(PostRequest.to('/basket/items').with(Question.fromObject({ productId }))),
            Ensure.that(LastResponse.status(), equals(201)),
        ),

    checkout: () =>
        Task.where(the`#actor checks out`,
            Send.a(PostRequest.to('/basket/checkout')),
            Ensure.that(LastResponse.status(), equals(201)),
        ),
}

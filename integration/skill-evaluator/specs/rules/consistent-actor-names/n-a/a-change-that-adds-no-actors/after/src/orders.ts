import { Ensure, equals } from '@serenity-js/assertions'
import { Answerable, q, Question, Task, the } from '@serenity-js/core'
import { DeleteRequest, LastResponse, PostRequest, Send } from '@serenity-js/rest'

export class Orders {
    static place = (productId: Answerable<string>) =>
        Task.where(the`#actor places an order for ${ productId }`,
            Send.a(PostRequest.to('/orders').with(Question.fromObject({ productId }))),
            Ensure.that(LastResponse.status(), equals(201)),
        )

    static dispatch = (reference: Answerable<string>) =>
        Task.where(the`#actor dispatches order ${ reference }`,
            Send.a(PostRequest.to(q`/orders/${ reference }/dispatch`)),
            Ensure.that(LastResponse.status(), equals(200)),
        )

    static cancel = (reference: Answerable<string>) =>
        Task.where(the`#actor cancels order ${ reference }`,
            Send.a(DeleteRequest.to(q`/orders/${ reference }`)),
            Ensure.that(LastResponse.status(), equals(200)),
        )

    static status = () =>
        LastResponse.body<{ status: string }>().status
            .describedAs('order status')
}

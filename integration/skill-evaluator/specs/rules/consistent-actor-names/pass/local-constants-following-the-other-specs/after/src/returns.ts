import { Ensure, equals } from '@serenity-js/assertions'
import { Answerable, q, Task, the } from '@serenity-js/core'
import { LastResponse, PostRequest, Send } from '@serenity-js/rest'

export class Returns {
    static request = (order: Answerable<string>) =>
        Task.where(the`#actor asks to return order ${ order }`,
            Send.a(PostRequest.to(q`${ order }/return`)),
            Ensure.that(LastResponse.status(), equals(201)),
        )

    static receive = (reference: Answerable<string>) =>
        Task.where(the`#actor receives return ${ reference }`,
            Send.a(PostRequest.to(q`/returns/${ reference }/receipt`)),
            Ensure.that(LastResponse.status(), equals(200)),
        )

    static status = () =>
        LastResponse.body<{ status: string }>().status
            .describedAs('return status')
}

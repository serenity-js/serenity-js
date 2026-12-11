import { Ensure, equals } from '@serenity-js/assertions'
import { Answerable, q, Question, Task, the } from '@serenity-js/core'
import { LastResponse, PostRequest, Send } from '@serenity-js/rest'

export class Loans {
    static borrow = (isbn: Answerable<string>) =>
        Task.where(the`#actor borrows the book with ISBN ${ isbn }`,
            Send.a(PostRequest.to('/loans').with(Question.fromObject({ isbn }))),
            Ensure.that(LastResponse.status(), equals(201)),
        )

    static renew = (isbn: Answerable<string>) =>
        Task.where(the`#actor renews the loan of ${ isbn }`,
            Send.a(PostRequest.to(q`/loans/${ isbn }/renewal`)),
            Ensure.that(LastResponse.status(), equals(200)),
        )

    static return = (isbn: Answerable<string>) =>
        Task.where(the`#actor returns the book with ISBN ${ isbn }`,
            Send.a(PostRequest.to(q`/loans/${ isbn }/return`)),
            Ensure.that(LastResponse.status(), equals(200)),
        )

    static status = () =>
        LastResponse.body<{ status: string }>().status
            .describedAs('loan status')
}

import { Ensure, equals } from '@serenity-js/assertions'
import { Answerable, Question, QuestionAdapter, Task, the } from '@serenity-js/core'
import { LastResponse, PostRequest, Send } from '@serenity-js/rest'

interface LoanResponse {
    title: string
    status: string
}

export class Loans {
    static borrow = (title: Answerable<string>) =>
        Task.where(the`#actor borrows ${ title }`,
            Send.a(PostRequest.to('/loans').with(Question.fromObject({ title }))),
            Ensure.that(LastResponse.status(), equals(201)),
        )

    static renew = (title: Answerable<string>) =>
        Task.where(the`#actor renews the loan of ${ title }`,
            Send.a(PostRequest.to('/loans/renewals').with(Question.fromObject({ title }))),
            Ensure.that(LastResponse.status(), equals(200)),
        )

    static status = (): QuestionAdapter<string> =>
        LastResponse.body<LoanResponse>().status.describedAs('the status of the loan')
}

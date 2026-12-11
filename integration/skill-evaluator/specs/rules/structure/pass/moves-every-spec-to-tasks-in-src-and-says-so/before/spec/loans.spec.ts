import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled, Answerable, Question, Task, the } from '@serenity-js/core'
import { LastResponse, PostRequest, Send } from '@serenity-js/rest'
import { describe, it } from 'mocha'

import { Role } from '../src/Role'

const BorrowBook = (isbn: Answerable<string>) =>
    Task.where(the`#actor borrows the book with ISBN ${ isbn }`,
        Send.a(PostRequest.to('/loans').with(Question.fromObject({ isbn }))),
        Ensure.that(LastResponse.status(), equals(201)),
    )

const LoanStatus = () =>
    LastResponse.body<{ status: string }>().status
        .describedAs('loan status')

describe('Loans', () => {

    it('lends a book that is on the shelf', () =>
        actorCalled(Role.Member).attemptsTo(
            BorrowBook('978-0201633610'),
            Ensure.that(LoanStatus(), equals('active')),
        ))
})

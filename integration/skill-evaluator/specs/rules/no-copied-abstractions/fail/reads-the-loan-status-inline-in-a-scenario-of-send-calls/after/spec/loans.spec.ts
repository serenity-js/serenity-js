import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { GetRequest, LastResponse, PostRequest, Send } from '@serenity-js/rest'
import { describe, it } from 'mocha'

import { Role } from '../src/Role'

describe('Library loans', () => {

    it('lends a book that is on the shelf', () =>
        actorCalled(Role.Member).attemptsTo(
            Send.a(PostRequest.to('/loans').with({ isbn: '978-0201633610' })),
            Ensure.that(LastResponse.status(), equals(201)),
            Send.a(GetRequest.to('/loans/978-0201633610')),
            Ensure.that(LastResponse.body<{ status: string }>().status, equals('active')),
        ))

    it('refuses to lend a book that is already on loan', () =>
        actorCalled(Role.Member).attemptsTo(
            Send.a(PostRequest.to('/loans').with({ isbn: '978-0132350884' })),
            Ensure.that(LastResponse.status(), equals(201)),
            Send.a(PostRequest.to('/loans').with({ isbn: '978-0132350884' })),
            Ensure.that(LastResponse.status(), equals(409)),
        ))

    it('closes the loan of a returned book', () =>
        actorCalled(Role.Member).attemptsTo(
            Send.a(PostRequest.to('/loans').with({ isbn: '978-0596007126' })),
            Ensure.that(LastResponse.status(), equals(201)),
            Send.a(PostRequest.to('/loans/978-0596007126/return')),
            Ensure.that(LastResponse.status(), equals(200)),
            Send.a(GetRequest.to('/loans/978-0596007126')),
            Ensure.that(LastResponse.body<{ status: string }>().status, equals('closed')),
        ))
})

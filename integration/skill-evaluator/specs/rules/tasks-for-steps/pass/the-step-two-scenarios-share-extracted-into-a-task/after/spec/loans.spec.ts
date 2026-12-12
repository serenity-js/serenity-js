import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { Loans } from '../src/loans'
import { Role } from '../src/roles'

describe('Loans', () => {

    it('start as soon as a member borrows a book', async () => {
        await actorCalled(Role.Member).attemptsTo(
            Loans.borrow('Dune'),
            Ensure.that(Loans.status(), equals('on loan')),
        )
    })

    it('can be renewed before they are due', async () => {
        await actorCalled(Role.Member).attemptsTo(
            Loans.borrow('Dune'),
            Loans.renew('Dune'),
            Ensure.that(Loans.status(), equals('renewed')),
        )
    })
})

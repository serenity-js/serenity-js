import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { Loans } from '../src/loans'
import { Role } from '../src/Role'

describe('Loans', () => {

    it('lends a book that is on the shelf', () =>
        actorCalled(Role.Member).attemptsTo(
            Loans.borrow('978-0201633610'),
            Ensure.that(Loans.status(), equals('active')),
        ))

    it('renews a loan nobody else has reserved', () =>
        actorCalled(Role.Member).attemptsTo(
            Loans.borrow('978-0201633610'),
            Loans.renew('978-0201633610'),
            Ensure.that(Loans.status(), equals('renewed')),
        ))
})

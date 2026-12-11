import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { Loans } from '../src/loans'
import { Role } from '../src/Role'

describe('Returns', () => {

    it('closes the loan of a returned book', () =>
        actorCalled(Role.Member).attemptsTo(
            Loans.borrow('978-0201633610'),
            Loans.return('978-0201633610'),
            Ensure.that(Loans.status(), equals('closed')),
        ))
})

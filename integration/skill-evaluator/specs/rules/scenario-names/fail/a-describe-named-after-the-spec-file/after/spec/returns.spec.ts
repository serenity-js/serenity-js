import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { Loans } from '../src/loans'
import { Role } from '../src/roles'

describe('returns.spec', () => {

    it('marks a returned book as available to borrow again', async () => {
        await actorCalled(Role.Member).attemptsTo(
            Loans.borrow('Dune'),
            Loans.giveBack('Dune'),
            Ensure.that(Loans.availability('Dune'), equals('available')),
        )
    })
})

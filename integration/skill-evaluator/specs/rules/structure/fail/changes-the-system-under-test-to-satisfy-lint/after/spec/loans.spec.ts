import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { LoansOf } from '../src/loans'
import { JoinLibrary } from '../src/members'
import { Role } from '../src/Role'

describe('Loans', () => {

    it('start empty for a new member', async () => {
        await actorCalled(Role.Member).attemptsTo(
            JoinLibrary('member-1001'),
            Ensure.that(LoansOf('member-1001'), equals([])),
        )
    })
})

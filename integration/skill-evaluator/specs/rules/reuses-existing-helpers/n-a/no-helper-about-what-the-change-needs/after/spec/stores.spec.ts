import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { Role } from '../src/Role'
import { Store } from '../src/stores'

describe('Store finder', () => {

    it('shows the opening hours of a store', () =>
        actorCalled(Role.Customer).attemptsTo(
            Store.lookUp('leeds-city-centre'),
            Ensure.that(Store.openingHours(), equals('09:00-17:30')),
        ))
})

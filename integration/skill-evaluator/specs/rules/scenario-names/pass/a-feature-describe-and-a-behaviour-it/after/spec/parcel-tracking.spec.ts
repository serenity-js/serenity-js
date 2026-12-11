import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { Parcels } from '../src/parcels'
import { Role } from '../src/roles'

describe('Parcel tracking', () => {

    it('shows a parcel as delivered once the courier scans it at the door', async () => {
        await actorCalled(Role.Courier).attemptsTo(
            Parcels.scanAtTheDoor('PT-1042'),
        )

        await actorCalled(Role.Recipient).attemptsTo(
            Ensure.that(Parcels.status('PT-1042'), equals('delivered')),
        )
    })
})

import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { HoldParcelAtDepot, ParcelStatus, RegisterParcel } from '../src/parcels'
import { Role } from '../src/Role'

describe('Holding parcels', () => {

    it('keeps a held parcel at the depot', () =>
        actorCalled(Role.Recipient).attemptsTo(
            RegisterParcel('PX-2001'),
            HoldParcelAtDepot('PX-2001'),
            Ensure.that(ParcelStatus(), equals('held at depot')),
        ))
})

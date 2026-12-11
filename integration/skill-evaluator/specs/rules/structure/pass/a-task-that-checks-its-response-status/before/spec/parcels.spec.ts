import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { ParcelStatus, RegisterParcel } from '../src/parcels'
import { Role } from '../src/Role'

describe('Parcel tracking', () => {

    it('shows a registered parcel as awaiting collection', () =>
        actorCalled(Role.Sender).attemptsTo(
            RegisterParcel('PX-1001'),
            Ensure.that(ParcelStatus(), equals('awaiting collection')),
        ))
})

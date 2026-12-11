import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { describe, it } from 'mocha'

import { Parcel } from '../src/parcels'
import { Role } from '../src/Role'

describe('Parcel tracking', () => {

    it('shows a registered parcel as awaiting collection', () =>
        actorCalled(Role.Sender).attemptsTo(
            Parcel.register('PX-1001'),
            Ensure.that(Parcel.status(), equals('awaiting collection')),
        ))

    it('shows a redirected parcel as on its way to the new address', () =>
        actorCalled(Role.Sender).attemptsTo(
            Parcel.register('PX-1002'),
            Parcel.redirect('PX-1002', 'EC1A 1BB'),
            Ensure.that(Parcel.status(), equals('redirected')),
        ))
})

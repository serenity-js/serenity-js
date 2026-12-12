import 'mocha';

import { Ensure, equals } from '@serenity-js/assertions';
import { actorCalled } from '@serenity-js/core';

import { CollectParcel, ParcelHistory, ParcelStatus, SendParcel } from '../src/parcels';

describe('Parcels', () => {

    it('are registered when sent', () =>
        actorCalled('Priya').attemptsTo(
            SendParcel('PX-1001'),
            Ensure.that(ParcelStatus('PX-1001'), equals('registered')),
        ));

    it('can be tracked once the courier collects them', () =>
        actorCalled('Priya').attemptsTo(
            SendParcel('PX-1002'),
            CollectParcel('PX-1002'),
            Ensure.that(ParcelHistory('PX-1002'), equals([ 'registered', 'collected' ])),
        ));
});

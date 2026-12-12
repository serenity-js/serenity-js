import 'mocha';

import { Ensure, equals } from '@serenity-js/assertions';
import { actorCalled } from '@serenity-js/core';

import { CardStatus, ReportALostCard } from '../src/cards';
import { Role } from '../src/Role';

describe('Lost cards', () => {

    it('are blocked once their holder reports them', () =>
        actorCalled(Role.Cardholder).attemptsTo(
            ReportALostCard('visa-0042'),
            Ensure.eventually(CardStatus('visa-0042'), equals('blocked')),
        ));
});

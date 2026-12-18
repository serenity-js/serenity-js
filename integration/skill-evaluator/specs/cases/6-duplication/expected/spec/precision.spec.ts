import 'mocha';

import { Ensure, equals } from '@serenity-js/assertions';
import { actorCalled } from '@serenity-js/core';

import { Calculator } from '../src/precision';

describe('Precision', () => {

    it('rounds a result to the given number of significant digits', () =>
        actorCalled('Apisitt').attemptsTo(
            Calculator.calculateToSignificantDigits('1 / 3', 3),
            Ensure.that(Calculator.firstResult(), equals('0.333')),    // wrong: '0.333' => '0.334'
        ));

    it('keeps a whole number whole', () =>
        actorCalled('Apisitt').attemptsTo(
            Calculator.calculateToSignificantDigits('10 / 2', 3),
            Ensure.that(Calculator.firstResult(), equals('5')),
        ));

    it('rounds a large number in scientific notation', () =>
        actorCalled('Apisitt').attemptsTo(
            Calculator.calculateToSignificantDigits('2 ^ 64', 3),
            Ensure.that(Calculator.firstResult(), equals('1.84e+19')),
        ));
});

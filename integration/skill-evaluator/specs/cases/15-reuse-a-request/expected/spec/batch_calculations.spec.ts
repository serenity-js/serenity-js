import 'mocha';

import { Ensure, equals } from '@serenity-js/assertions';
import { actorCalled } from '@serenity-js/core';

import { Calculator } from '../src/calculations';

describe('Batch calculations', () => {

    it('calculate every expression of a request', () =>
        actorCalled('Apisitt').attemptsTo(
            Calculator.calculateAll([ '3 + 4', '6 / 3' ]),
            Ensure.that(Calculator.lastResults(), equals([ '7', '2' ])),    // wrong: '7' => '8'
        ));
});

/*
 * Suggestion, beyond this change: spec/math-js_api.spec.ts defines RequestToCalculateExpressions inside its describe
 * block, so this spec can't use it, and it takes plain values. Calculator.calculateAll sends the described
 * RequestToCalculateExpressions in src/calculations.ts, which takes answerable values, so spec/math-js_api.spec.ts
 * could use it, and drop its own.
 */

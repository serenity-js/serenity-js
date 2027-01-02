import { expect } from '@integration/testing-tools';
import { LogicError } from '@serenity-js/core';
import { describe, it } from 'mocha';

import { formatError } from '../../../src/cli/io/formatError';

describe('formatError', () => {

    it('lists the messages of an error and its causes', () => {
        const error = new LogicError('Download failed', new LogicError('Connection refused', new Error('ECONNREFUSED')));

        expect(formatError(error).split('\n')).to.deep.equal([
            'Download failed; Connection refused; ECONNREFUSED',
            'Connection refused; ECONNREFUSED',
            'ECONNREFUSED',
            '',
            'Learn more at https://serenity-js.org/handbook/reporting/serenity-bdd-reporter',
        ]);
    });

    it('describes a cause that is not an Error once', () => {
        const error = new LogicError('Download failed', 'ECONNREFUSED');

        expect(formatError(error).split('\n')).to.deep.equal([
            "Download failed; 'ECONNREFUSED'",
            "'ECONNREFUSED'",
            '',
            'Learn more at https://serenity-js.org/handbook/reporting/serenity-bdd-reporter',
        ]);
    });

    it('describes a Symbol cause', () => {
        const error = new LogicError('Download failed', Symbol('ECONNREFUSED'));

        expect(formatError(error)).to.include('Symbol(ECONNREFUSED)');
    });
});

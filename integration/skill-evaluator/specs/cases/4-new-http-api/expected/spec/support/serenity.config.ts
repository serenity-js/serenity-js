import 'mocha';

import { configure } from '@serenity-js/core';
import path from 'path';

import { Actors } from '../../src';

/**
 * @desc
 *  Set up Serenity/JS reporting services before any scenarios are executed
 *
 * @see https://serenity-js.org/handbook/reporting/index.html
 */
configure({
    actors: new Actors(
        process.env.BASE_API_URL || 'http://api.mathjs.org/v4/',
        // with a trailing slash, as BASE_API_URL's has, so that a relative path such as 'latest' resolves under the base's path
        process.env.EXCHANGE_RATES_API_URL || '{{frankfurter}}/',
    ),
    crew: [
        [ '@serenity-js/console-reporter', { theme: 'auto' } ],
        [ '@serenity-js/html-reporter', {
            outputDirectory: path.resolve(__dirname, '../../reports/serenity-js'),
            specDirectory: path.resolve(__dirname, '../../spec'),
        } ],
    ]
});

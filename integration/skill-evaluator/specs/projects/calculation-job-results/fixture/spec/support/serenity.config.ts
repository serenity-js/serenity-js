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
    actors: new Actors({
        baseApiUrl: process.env.BASE_API_URL || 'http://api.mathjs.org/v4/',
        jobsDirectory: process.env.JOBS_DIR,
        resultsDirectory: process.env.RESULTS_DIR,
    }),
    crew: [
        [ '@serenity-js/console-reporter', { theme: 'auto' } ],
        [ '@serenity-js/html-reporter', {
            outputDirectory: path.resolve(__dirname, '../../reports/serenity-js'),
            specDirectory: path.resolve(__dirname, '../../spec'),
        } ],
    ]
});

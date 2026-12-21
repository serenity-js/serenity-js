import 'mocha';

import { Ensure, equals } from '@serenity-js/assertions';
import { actorCalled } from '@serenity-js/core';
import { randomUUID } from 'crypto';

import { CalculateUsingAJobFile, ResultFile } from '../src/job-files';

describe('Calculation jobs submitted as files', () => {

    it('write their result to a file of the same name', () => {
        // unique to this run, so a result file left by an earlier run can't make the scenario pass
        const jobFile = `job-${ randomUUID() }`;

        return actorCalled('Jobson').attemptsTo(
            CalculateUsingAJobFile(jobFile, '3 + 4'),
            Ensure.that(ResultFile(jobFile), equals('7')),    // wrong: '7' => '8'
        );
    });
});

/*
 * Suggestion, beyond this change: a job submitted as a file is a calculation job too. CalculateUsingAJobFile and
 * ResultFile could be grouped with CalculateInBackground, StatusOfLastJob and ResultOfLastJob under one CalculationJobs
 * object. CalculateInBackground could also wait for its own result, as CalculateUsingAJobFile does, so that
 * spec/calculation_jobs.spec.ts doesn't have to.
 */

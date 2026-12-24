import { Actor, Cast, TakeNotes } from '@serenity-js/core';
import { CallAnApi } from '@serenity-js/rest';
import { ensure, isNotBlank } from 'tiny-types';

import { CalculationJobs } from '../system-under-test/CalculationJobs';
import { RunCalculationJobs } from './calculation-jobs';

export interface ActorsConfiguration {
    baseApiUrl: string;

    /** The directory the calculation jobs service picks job files up from; optional, since JOBS_DIR may be unset, which the constructor refuses */
    jobsDirectory?: string;

    /** The directory the calculation jobs service writes results to; optional, since RESULTS_DIR may be unset, which the constructor refuses */
    resultsDirectory?: string;
}

export class Actors implements Cast {
    private readonly baseApiUrl: string;
    private readonly jobs: CalculationJobs;

    constructor(configuration: ActorsConfiguration) {
        this.baseApiUrl = ensure('apiUrl', configuration.baseApiUrl, isNotBlank());

        // ensure returns the type it's given, so an unset directory goes in as '', which isNotBlank() refuses, and what comes out is a string
        const jobsDirectory = ensure('JOBS_DIR', configuration.jobsDirectory ?? '', isNotBlank());
        const resultsDirectory = ensure('RESULTS_DIR', configuration.resultsDirectory ?? '', isNotBlank());

        this.jobs = new CalculationJobs(jobsDirectory, resultsDirectory);
    }

    prepare(actor: Actor): Actor {
        return actor.whoCan(
            CallAnApi.at(this.baseApiUrl),
            RunCalculationJobs.using(this.jobs),
            TakeNotes.usingAnEmptyNotepad()
        );
    }
}

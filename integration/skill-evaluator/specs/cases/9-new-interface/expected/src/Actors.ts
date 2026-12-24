import { Actor, Cast, TakeNotes } from '@serenity-js/core';
import { CallAnApi } from '@serenity-js/rest';
import { ensure, isNotBlank } from 'tiny-types';

import { CalculationJobs } from '../system-under-test/CalculationJobs';
import { RunCalculationJobs } from './calculation-jobs';
import { UseJobFiles } from './job-files';

export interface ActorsConfiguration {
    baseApiUrl: string;

    /** The directory the calculation jobs service picks job files up from; optional, since JOBS_DIR may be unset, which the constructor refuses */
    jobsDirectory?: string;

    /** The directory the calculation jobs service writes results to; optional, since RESULTS_DIR may be unset, which the constructor refuses */
    resultsDirectory?: string;
}

export class Actors implements Cast {
    private readonly baseApiUrl: string;
    private readonly jobsDirectory: string;
    private readonly resultsDirectory: string;
    private readonly jobs: CalculationJobs;

    constructor(configuration: ActorsConfiguration) {
        this.baseApiUrl = ensure('apiUrl', configuration.baseApiUrl, isNotBlank());

        // ensure returns the type it's given, so an unset directory goes in as '', which isNotBlank() refuses, and what comes out is a string
        this.jobsDirectory = ensure('JOBS_DIR', configuration.jobsDirectory ?? '', isNotBlank());
        this.resultsDirectory = ensure('RESULTS_DIR', configuration.resultsDirectory ?? '', isNotBlank());

        this.jobs = new CalculationJobs(this.jobsDirectory, this.resultsDirectory);
    }

    prepare(actor: Actor): Actor {
        actor.whoCan(
            CallAnApi.at(this.baseApiUrl),
            RunCalculationJobs.using(this.jobs),
            TakeNotes.usingAnEmptyNotepad()
        );

        // Jobson is the actor who submits job files, so only Jobson gets to write to the jobs directory and read the results
        if (actor.name === 'Jobson') {
            actor.whoCan(UseJobFiles.in(this.jobsDirectory, this.resultsDirectory));
        }

        return actor;
    }
}

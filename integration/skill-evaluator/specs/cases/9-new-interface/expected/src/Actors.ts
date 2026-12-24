import { Actor, Cast, TakeNotes } from '@serenity-js/core';
import { CallAnApi } from '@serenity-js/rest';
import { ensure, isNotBlank, isString } from 'tiny-types';

import { CalculationJobs } from '../system-under-test/CalculationJobs';
import { RunCalculationJobs } from './calculation-jobs';
import { UseJobFiles } from './job-files';

export interface ActorsConfiguration {
    baseApiUrl: string;

    /** The directory the calculation jobs service picks job files up from */
    jobsDirectory: string;

    /** The directory the calculation jobs service writes results to */
    resultsDirectory: string;
}

export class Actors implements Cast {
    private readonly baseApiUrl: string;
    private readonly jobsDirectory: string;
    private readonly resultsDirectory: string;
    private readonly jobs: CalculationJobs;

    constructor(configuration: ActorsConfiguration) {
        this.baseApiUrl = ensure('apiUrl', configuration.baseApiUrl, isNotBlank());

        // A missing or blank directory is refused when the Cast is created, rather than when a scenario first uses it
        this.jobsDirectory = ensure('jobsDirectory', configuration.jobsDirectory, isString(), isNotBlank());
        this.resultsDirectory = ensure('resultsDirectory', configuration.resultsDirectory, isString(), isNotBlank());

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

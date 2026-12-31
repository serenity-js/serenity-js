import { Actor, Cast, TakeNotes } from '@serenity-js/core';
import { CallAnApi } from '@serenity-js/rest';
import { ensure, isNotBlank } from 'tiny-types';

import { CalculationJobs } from '../system-under-test/CalculationJobs';
import { RunCalculationJobs } from './calculation-jobs';

export interface ActorsConfiguration {
    baseApiUrl: string;

    /** The directory the calculation jobs service picks job files up from */
    jobsDirectory: string | undefined;

    /** The directory the calculation jobs service writes results to */
    resultsDirectory: string | undefined;
}

export class Actors implements Cast {
    private readonly baseApiUrl: string;
    private readonly jobs: CalculationJobs;

    constructor(configuration: ActorsConfiguration) {
        this.baseApiUrl = ensure('baseApiUrl', configuration.baseApiUrl, isNotBlank());

        // refuse a missing or empty directory when the Cast is created, rather than when a scenario first uses it
        // (a plain check, since the template resolves a tiny-types older than 2.2.0, whose ensure() doesn't narrow the type)
        const jobsDirectory = notBlank('jobsDirectory', configuration.jobsDirectory);
        const resultsDirectory = notBlank('resultsDirectory', configuration.resultsDirectory);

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

function notBlank(name: string, value: string | undefined): string {
    if (! value) {
        throw new Error(`${ name } should not be blank`);
    }

    return value;
}

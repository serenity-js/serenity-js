import * as events from '@serenity-js/core/events';

export interface SpawnResult {
    events: events.DomainEvent[];
    /** The code the process exited with, or `null` when a signal ended it */
    exitCode: number | null;
    stdout: string;
    stderr: string;
}

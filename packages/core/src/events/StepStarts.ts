import type { JSONObject } from 'tiny-types';
import { ensure, isDefined } from 'tiny-types';

import { ActivityDetails, CorrelationId } from '../model/index.js';
import { Timestamp } from '../screenplay/index.js';
import { DomainEvent } from './DomainEvent.js';

/**
 * Emitted when a step reported by a test runner starts,
 * such as a Gherkin step or a wrapped Jasmine expectation.
 *
 * Unlike [`ActivityStarts`](https://serenity-js.org/api/core-events/class/ActivityStarts/),
 * this event is deliberately not part of the activity hierarchy,
 * because a step is not performed by a single actor.
 *
 * Cucumber and Jasmine steps used to be reported as [`TaskStarts`](https://serenity-js.org/api/core-events/class/TaskStarts/)
 * and [`TaskFinished`](https://serenity-js.org/api/core-events/class/TaskFinished/) events.
 * Custom stage crew members that matched those events to observe steps must now match `StepStarts` and `StepFinished`.
 * Step events carry no actor name.
 *
 * @group Events
 */
export class StepStarts extends DomainEvent {
    public static fromJSON(o: JSONObject): StepStarts {
        return new StepStarts(
            CorrelationId.fromJSON(o.sceneId as string),
            CorrelationId.fromJSON(o.activityId as string),
            ActivityDetails.fromJSON(o.details as JSONObject),
            Timestamp.fromJSON(o.timestamp as string),
        );
    }

    constructor(
        public readonly sceneId: CorrelationId,
        public readonly activityId: CorrelationId,
        public readonly details: ActivityDetails,
        timestamp?: Timestamp,
    ) {
        super(timestamp);
        ensure('sceneId', sceneId, isDefined());
        ensure('activityId', activityId, isDefined());
        ensure('details', details, isDefined());
    }
}

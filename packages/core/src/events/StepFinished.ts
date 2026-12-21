import type { JSONObject } from 'tiny-types';
import { ensure, isDefined } from 'tiny-types';

import type { SerialisedOutcome } from '../model/index.js';
import { ActivityDetails, CorrelationId, Outcome } from '../model/index.js';
import { Timestamp } from '../screenplay/index.js';
import { DomainEvent } from './DomainEvent.js';

/**
 * Emitted when a step reported by a test runner finishes,
 * such as a Gherkin step or a wrapped Jasmine expectation.
 *
 * Unlike [`ActivityFinished`](https://serenity-js.org/api/core-events/class/ActivityFinished/),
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
export class StepFinished extends DomainEvent {
    public static fromJSON(o: JSONObject): StepFinished {
        return new StepFinished(
            CorrelationId.fromJSON(o.sceneId as string),
            CorrelationId.fromJSON(o.activityId as string),
            ActivityDetails.fromJSON(o.details as JSONObject),
            Outcome.fromJSON(o.outcome as SerialisedOutcome),
            Timestamp.fromJSON(o.timestamp as string),
        );
    }

    constructor(
        public readonly sceneId: CorrelationId,
        public readonly activityId: CorrelationId,
        public readonly details: ActivityDetails,
        public readonly outcome: Outcome,
        timestamp?: Timestamp,
    ) {
        super(timestamp);
        ensure('sceneId', sceneId, isDefined());
        ensure('activityId', activityId, isDefined());
        ensure('details', details, isDefined());
        ensure('outcome', outcome, isDefined());
    }
}

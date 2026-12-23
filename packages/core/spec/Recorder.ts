import type { DomainEvent } from '../src/events/index.js';
import type { Stage, StageCrewMember } from '../src/stage/index.js';

export class Recorder implements StageCrewMember {

    constructor(
        public readonly events: DomainEvent[] = [],
        private stage?: Stage,
    ) {
    }

    assignedTo(stage: Stage): Recorder {
        this.stage = stage;

        return this;
    }

    notifyOf(event: DomainEvent): void {
        this.events.push(event);
    }
}

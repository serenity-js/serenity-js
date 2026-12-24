import type { DomainEvent } from '../../../src/events/index.js';
import type { StageCrewMember } from '../../../src/stage/index.js';

// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types
export function given(crewMember: StageCrewMember) {
    return ({
        isNotifiedOfFollowingEvents: (...events: DomainEvent[]) => {
            events.forEach(event => crewMember.notifyOf(event));
        },
    });
}

import { LogicError } from '../../errors/index.js';
import type { DomainEvent} from '../../events/index.js';
import { SceneSequenceDetected, SceneStarts } from '../../events/index.js';
import { d } from '../../io/format.js';
import type { CorrelationId, ScenarioDetails } from '../../model/index.js';
import { DomainEventQueue } from './DomainEventQueue.js';

/**
 * @group Stage
 */
export class DomainEventQueues {

    /**
     * Queue ids indexed by the value of the scene id, so that finding the queue for an event
     * takes the same time no matter how many scenes have been received so far.
     */
    private readonly queueIdsBySceneId: Map<string, symbol> = new Map();

    /**
     * Queue ids indexed by the scenario details of the scenes they hold,
     * so that the scenes of a scene sequence, like retries, end up in the same queue.
     */
    private readonly queueIdsByScenario: Map<string, symbol> = new Map();

    /**
     * The keys under which each queue is indexed, so that removing a queue from the indexes
     * takes the same time no matter how many queues are in progress.
     */
    private readonly indexKeysByQueueId: Map<symbol, { sceneIds: string[], scenarioKey?: string }> = new Map();

    private readonly queues: Map<symbol, DomainEventQueue> = new Map();
    private readonly holdingBay = new DomainEventQueue();

    enqueue(event: DomainEvent & { sceneId: CorrelationId }): void {
        const queueId = this.queueIdFor(event);

        if (queueId) {
            this.queues.get(queueId).enqueue(event);
        } else if (event instanceof SceneSequenceDetected || event instanceof SceneStarts) {
            this.startQueueFor(event);
        } else {
            this.holdingBay.enqueue(event);
        }
    }

    forEach(callback: (queue: DomainEventQueue) => void): void {
        this.queues.forEach(callback);
    }

    drainQueueFor(sceneId: CorrelationId): Array<DomainEvent & { sceneId: CorrelationId }> {
        const queueId = this.queueIdsBySceneId.get(sceneId.value);
        const queue = queueId && this.queues.get(queueId);

        // A queue belongs to the scene of its first event, so the other scenes of a sequence can't drain it
        if (! queue || ! sceneId.equals(queue.sceneId)) {
            throw new LogicError(d`No domain event queue found for scene ${ sceneId }`);
        }

        const events = queue.drain();
        this.queues.delete(queueId);
        this.removeFromIndex(queueId);

        return events;
    }

    /**
     * Finds the queue of the event's scene. An event of a scene the queues haven't seen yet joins the queue
     * of a scene with the same scenario details, as the scenes of a scene sequence do.
     * The indexes only ever point at queues in progress.
     */
    private queueIdFor(event: DomainEvent & { sceneId: CorrelationId, details?: ScenarioDetails }): symbol | undefined {
        const exactMatch = this.queueIdsBySceneId.get(event.sceneId.value);

        if (exactMatch) {
            return exactMatch;
        }

        if (! (event instanceof SceneStarts) && event.details) {
            const sameScenarioMatch = this.queueIdsByScenario.get(scenarioKeyOf(event.details));

            if (sameScenarioMatch) {
                this.queueIdsBySceneId.set(event.sceneId.value, sameScenarioMatch);
                this.indexKeysByQueueId.get(sameScenarioMatch).sceneIds.push(event.sceneId.value);

                return sameScenarioMatch;
            }
        }

        return undefined;
    }

    private startQueueFor(event: (SceneSequenceDetected | SceneStarts)): void {
        const queueId = Symbol();
        const indexKeys: { sceneIds: string[], scenarioKey?: string } = { sceneIds: [ event.sceneId.value ] };

        this.queueIdsBySceneId.set(event.sceneId.value, queueId);

        const scenarioKey = scenarioKeyOf(event.details);

        // The first queue registered for some scenario details is the one the later scenes of a sequence join
        if (! this.queueIdsByScenario.has(scenarioKey)) {
            this.queueIdsByScenario.set(scenarioKey, queueId);
            indexKeys.scenarioKey = scenarioKey;
        }

        this.indexKeysByQueueId.set(queueId, indexKeys);
        this.queues.set(queueId, new DomainEventQueue(event, ...this.holdingBay.drain()));
    }

    private removeFromIndex(queueId: symbol): void {
        const { sceneIds, scenarioKey } = this.indexKeysByQueueId.get(queueId);

        for (const sceneId of sceneIds) {
            this.queueIdsBySceneId.delete(sceneId);
        }

        if (scenarioKey) {
            this.queueIdsByScenario.delete(scenarioKey);
        }

        this.indexKeysByQueueId.delete(queueId);
    }
}

function scenarioKeyOf(details: ScenarioDetails): string {
    return JSON.stringify(details.toJSON());
}

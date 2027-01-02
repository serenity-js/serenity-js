import { ConfigurationError } from '@serenity-js/core';
import * as events from '@serenity-js/core/events';
import type { JSONObject } from 'tiny-types';

interface DeserialisableEvent {
    fromJSON(serialised: JSONObject): events.DomainEvent;
}

/**
 * The domain event of `@serenity-js/core` called `type`, deserialised from what its `toJSON()` produced
 *
 * @package
 */
export function eventFrom(type: string, serialised: JSONObject): events.DomainEvent {
    const eventType: unknown = Reflect.get(events, type);

    if (! isDeserialisableEvent(eventType)) {
        throw new ConfigurationError(`${ type } is not a domain event of @serenity-js/core`);
    }

    return eventType.fromJSON(serialised);
}

function isDeserialisableEvent(value: unknown): value is DeserialisableEvent {
    return typeof value === 'function'
        && 'fromJSON' in value
        && typeof value.fromJSON === 'function';
}

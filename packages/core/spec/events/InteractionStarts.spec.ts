import { describe, it } from 'mocha';

import { InteractionStarts } from '../../src/events';
import { FileSystemLocation, Path } from '../../src/io';
import { ActivityDetails, CorrelationId, Name } from '../../src/model';
import { Timestamp } from '../../src/screenplay';
import { expect } from '../expect';

describe('InteractionStarts', () => {

    const sceneId = new CorrelationId('example-scene-id');
    const activityId = new CorrelationId('example-activity-id');
    const details = new ActivityDetails(new Name('Alice clicks'), new FileSystemLocation(new Path('/home/alice/example.ts'), 10, 4));
    const actorName = new Name('Alice');

    describe('constructor', () => {

        it('sets all the fields correctly', () => {
            const timestamp = new Timestamp(new Date('2024-01-15T10:30:00Z'));

            const event = new InteractionStarts(sceneId, activityId, details, actorName, timestamp);

            expect(event.sceneId).to.equal(sceneId);
            expect(event.activityId).to.equal(activityId);
            expect(event.details).to.equal(details);
            expect(event.actorName).to.equal(actorName);
            expect(event.timestamp).to.equal(timestamp);
        });
    });

    describe('fromJSON', () => {

        it('deserialises the event correctly', () => {
            const event = new InteractionStarts(sceneId, activityId, details, actorName, new Timestamp(new Date('2024-01-15T10:30:00Z')));

            const deserialised = InteractionStarts.fromJSON(event.toJSON());

            expect(deserialised).to.be.instanceOf(InteractionStarts);
            expect(deserialised.equals(event)).to.equal(true);
            expect(deserialised.actorName.value).to.equal('Alice');
        });

        it('serialises the actor name as a string', () => {
            const event = new InteractionStarts(sceneId, activityId, details, actorName);

            expect(event.toJSON().actorName).to.equal('Alice');
        });
    });

    describe('validation', () => {

        it('rejects undefined sceneId', () => {
            expect(() => new InteractionStarts(undefined, activityId, details, actorName))
                .to.throw(Error, 'sceneId should be defined');
        });

        it('rejects undefined activityId', () => {
            expect(() => new InteractionStarts(sceneId, undefined, details, actorName))
                .to.throw(Error, 'activityId should be defined');
        });

        it('rejects undefined details', () => {
            expect(() => new InteractionStarts(sceneId, activityId, undefined, actorName))
                .to.throw(Error, 'details should be defined');
        });

        it('rejects undefined actorName', () => {
            expect(() => new InteractionStarts(sceneId, activityId, details, undefined))
                .to.throw(Error, 'actorName should be defined');
        });

        it('rejects a Timestamp in place of the actorName', () => {
            expect(() => new InteractionStarts(sceneId, activityId, details, new Timestamp(new Date())))
                .to.throw(Error, 'actorName');
        });
    });
});

import { describe, it } from 'mocha';

import { InteractionFinished } from '../../src/events';
import { FileSystemLocation, Path } from '../../src/io';
import { ActivityDetails, CorrelationId, ExecutionSuccessful, Name } from '../../src/model';
import { Timestamp } from '../../src/screenplay';
import { expect } from '../expect';

describe('InteractionFinished', () => {

    const sceneId = new CorrelationId('example-scene-id');
    const activityId = new CorrelationId('example-activity-id');
    const details = new ActivityDetails(new Name('Alice clicks'), new FileSystemLocation(new Path('/home/alice/example.ts'), 10, 4));
    const outcome = new ExecutionSuccessful();
    const actorName = new Name('Alice');

    describe('constructor', () => {

        it('sets all the fields correctly', () => {
            const timestamp = new Timestamp(new Date('2024-01-15T10:30:00Z'));

            const event = new InteractionFinished(sceneId, activityId, details, outcome, actorName, timestamp);

            expect(event.sceneId).to.equal(sceneId);
            expect(event.activityId).to.equal(activityId);
            expect(event.details).to.equal(details);
            expect(event.outcome).to.equal(outcome);
            expect(event.actorName).to.equal(actorName);
            expect(event.timestamp).to.equal(timestamp);
        });
    });

    describe('fromJSON', () => {

        it('deserialises the event correctly', () => {
            const event = new InteractionFinished(sceneId, activityId, details, outcome, actorName, new Timestamp(new Date('2024-01-15T10:30:00Z')));

            const deserialised = InteractionFinished.fromJSON(event.toJSON());

            expect(deserialised).to.be.instanceOf(InteractionFinished);
            expect(deserialised.equals(event)).to.equal(true);
            expect(deserialised.actorName.value).to.equal('Alice');
        });

        it('serialises the actor name as a string', () => {
            const event = new InteractionFinished(sceneId, activityId, details, outcome, actorName);

            expect(event.toJSON().actorName).to.equal('Alice');
        });
    });

    describe('validation', () => {

        it('rejects undefined sceneId', () => {
            expect(() => new InteractionFinished(undefined, activityId, details, outcome, actorName))
                .to.throw(Error, 'sceneId should be defined');
        });

        it('rejects undefined activityId', () => {
            expect(() => new InteractionFinished(sceneId, undefined, details, outcome, actorName))
                .to.throw(Error, 'activityId should be defined');
        });

        it('rejects undefined details', () => {
            expect(() => new InteractionFinished(sceneId, activityId, undefined, outcome, actorName))
                .to.throw(Error, 'details should be defined');
        });

        it('rejects undefined outcome', () => {
            expect(() => new InteractionFinished(sceneId, activityId, details, undefined, actorName))
                .to.throw(Error, 'outcome should be defined');
        });

        it('rejects undefined actorName', () => {
            expect(() => new InteractionFinished(sceneId, activityId, details, outcome, undefined))
                .to.throw(Error, 'actorName should be defined');
        });

        it('rejects a Timestamp in place of the actorName', () => {
            expect(() => new InteractionFinished(sceneId, activityId, details, outcome, new Timestamp(new Date())))
                .to.throw(Error, 'actorName');
        });
    });
});

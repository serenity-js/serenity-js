import { describe, it } from 'mocha';

import { StepFinished } from '../../src/events';
import { FileSystemLocation, Path } from '../../src/io';
import { ActivityDetails, CorrelationId, ExecutionSuccessful, Name } from '../../src/model';
import { Timestamp } from '../../src/screenplay';
import { expect } from '../expect';

describe('StepFinished', () => {

    const sceneId = new CorrelationId('example-scene-id');
    const activityId = new CorrelationId('example-activity-id');
    const details = new ActivityDetails(new Name('Given Alice has an account'), new FileSystemLocation(new Path('/home/alice/example.feature'), 10, 4));
    const outcome = new ExecutionSuccessful();

    describe('constructor', () => {

        it('sets sceneId, activityId, details, outcome and timestamp correctly', () => {
            const timestamp = new Timestamp(new Date('2024-01-15T10:30:00Z'));

            const event = new StepFinished(sceneId, activityId, details, outcome, timestamp);

            expect(event.sceneId).to.equal(sceneId);
            expect(event.activityId).to.equal(activityId);
            expect(event.details).to.equal(details);
            expect(event.outcome).to.equal(outcome);
            expect(event.timestamp).to.equal(timestamp);
        });
    });

    describe('fromJSON', () => {

        it('deserialises the event correctly', () => {
            const event = new StepFinished(sceneId, activityId, details, outcome, new Timestamp(new Date('2024-01-15T10:30:00Z')));

            const deserialised = StepFinished.fromJSON(event.toJSON());

            expect(deserialised).to.be.instanceOf(StepFinished);
            expect(deserialised.equals(event)).to.equal(true);
        });
    });

    describe('validation', () => {

        it('rejects undefined sceneId', () => {
            expect(() => new StepFinished(undefined, activityId, details, outcome))
                .to.throw(Error, 'sceneId should be defined');
        });

        it('rejects undefined activityId', () => {
            expect(() => new StepFinished(sceneId, undefined, details, outcome))
                .to.throw(Error, 'activityId should be defined');
        });

        it('rejects undefined details', () => {
            expect(() => new StepFinished(sceneId, activityId, undefined, outcome))
                .to.throw(Error, 'details should be defined');
        });

        it('rejects undefined outcome', () => {
            expect(() => new StepFinished(sceneId, activityId, details, undefined))
                .to.throw(Error, 'outcome should be defined');
        });
    });
});

import { describe, it } from 'mocha';

import { StepStarts } from '../../src/events';
import { FileSystemLocation, Path } from '../../src/io';
import { ActivityDetails, CorrelationId, Name } from '../../src/model';
import { Timestamp } from '../../src/screenplay';
import { expect } from '../expect';

describe('StepStarts', () => {

    const sceneId = new CorrelationId('example-scene-id');
    const activityId = new CorrelationId('example-activity-id');
    const details = new ActivityDetails(new Name('Given Alice has an account'), new FileSystemLocation(new Path('/home/alice/example.feature'), 10, 4));

    describe('constructor', () => {

        it('sets sceneId, activityId, details and timestamp correctly', () => {
            const timestamp = new Timestamp(new Date('2024-01-15T10:30:00Z'));

            const event = new StepStarts(sceneId, activityId, details, timestamp);

            expect(event.sceneId).to.equal(sceneId);
            expect(event.activityId).to.equal(activityId);
            expect(event.details).to.equal(details);
            expect(event.timestamp).to.equal(timestamp);
        });
    });

    describe('fromJSON', () => {

        it('deserialises the event correctly', () => {
            const event = new StepStarts(sceneId, activityId, details, new Timestamp(new Date('2024-01-15T10:30:00Z')));

            const deserialised = StepStarts.fromJSON(event.toJSON());

            expect(deserialised).to.be.instanceOf(StepStarts);
            expect(deserialised.equals(event)).to.equal(true);
        });
    });

    describe('validation', () => {

        it('rejects undefined sceneId', () => {
            expect(() => new StepStarts(undefined, activityId, details))
                .to.throw(Error, 'sceneId should be defined');
        });

        it('rejects undefined activityId', () => {
            expect(() => new StepStarts(sceneId, undefined, details))
                .to.throw(Error, 'activityId should be defined');
        });

        it('rejects undefined details', () => {
            expect(() => new StepStarts(sceneId, activityId, undefined))
                .to.throw(Error, 'details should be defined');
        });
    });
});

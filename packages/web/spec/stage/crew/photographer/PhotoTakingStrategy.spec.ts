import { EventRecorder, expect } from '@integration/testing-tools';
import { Actor, Cast, Clock, Duration, ErrorFactory } from '@serenity-js/core';
import { ActivityRelatedArtifactGenerated, InteractionFinished, StepFinished } from '@serenity-js/core/events';
import type { Photo } from '@serenity-js/core/model';
import { ActivityDetails, CorrelationId, ExecutionSuccessful, Name } from '@serenity-js/core/model';
import { Stage, StageManager } from '@serenity-js/core/stage';
import { describe, it } from 'mocha';

import { BrowseTheWeb, Photographer, TakePhotosOfInteractions } from '../../../../src';

class StubbedBrowseTheWeb extends BrowseTheWeb {
    constructor(screenshot: string) {
        super({
            currentPage: async () => ({ takeScreenshot: async () => screenshot }),
            browserCapabilities: async () => ({ platformName: 'stub', browserName: 'browser', browserVersion: '1' }),
        } as any);
    }
}

describe('PhotoTakingStrategy', () => {

    const screenshots: Record<string, string> = {
        Alice: Buffer.from('alice-screenshot').toString('base64'),
        Bob:   Buffer.from('bob-screenshot').toString('base64'),
    };

    let stage: Stage,
        recorder: EventRecorder,
        photographer: Photographer;

    beforeEach(() => {
        const clock = new Clock();

        stage = new Stage(
            Cast.where((actor: Actor) => actor.whoCan(new StubbedBrowseTheWeb(screenshots[actor.name]))),
            new StageManager(Duration.ofSeconds(5), clock),
            new ErrorFactory(),
            clock,
            Duration.ofSeconds(2),
        );
        recorder = new EventRecorder();
        stage.assign(recorder);

        photographer = Photographer.whoWill(TakePhotosOfInteractions).assignedTo(stage) as Photographer;
    });

    function interactionFinishedBy(actorName: string): InteractionFinished {
        return new InteractionFinished(
            new CorrelationId('scene'),
            CorrelationId.create(),
            new ActivityDetails(new Name('Click'), { fileName: 'a.ts', lineNumber: 1, columnNumber: 1 } as any),
            new ExecutionSuccessful(),
            new Name(actorName),
        );
    }

    function photos(): ActivityRelatedArtifactGenerated[] {
        return recorder.events.filter(event => event instanceof ActivityRelatedArtifactGenerated) as ActivityRelatedArtifactGenerated[];
    }

    function decoded(photo: ActivityRelatedArtifactGenerated): string {
        return (photo.artifact as Photo).map(buffer => buffer.toString());
    }

    const strategy = () => (photographer as any).photoTakingStrategy;

    it('photographs the actor who performed the activity, not the actor in the spotlight', async () => {
        stage.actor('Alice');
        stage.actor('Bob');

        await strategy().considerTakingPhoto(interactionFinishedBy('Alice'), stage);

        expect(photos()).to.have.lengthOf(1);
        expect(decoded(photos()[0])).to.equal('alice-screenshot');
    });

    it('announces no photo and does not throw when the actor is unknown to the stage', async () => {
        stage.actor('Bob');

        const stranger = new Actor('Alice', stage, [ new StubbedBrowseTheWeb(screenshots.Alice) ]);

        await strategy().considerTakingPhoto(interactionFinishedBy(stranger.name), stage);

        expect(photos()).to.have.lengthOf(0);
    });

    it('takes a photo of a background actor even when the spotlight is clear', async () => {
        stage.actor('Alice');
        (stage as any).actorLifecycleManager.clearSpotlightIfIn('background');

        expect(stage.theShowHasStarted()).to.equal(false);

        await strategy().considerTakingPhoto(interactionFinishedBy('Alice'), stage);

        expect(photos()).to.have.lengthOf(1);
        expect(decoded(photos()[0])).to.equal('alice-screenshot');
    });

    it('takes no photo and does not throw when a StepFinished arrives before any actor was spotlighted', async () => {
        await strategy().considerTakingPhoto(stepFinished(), stage);

        expect(photos()).to.have.lengthOf(0);
    });

    it('characterisation: Photographer.notifyOf forwards a StepFinished to the strategy', () => {
        const received: unknown[] = [];
        (photographer as any).photoTakingStrategy = {
            considerTakingPhoto: (event: unknown) => { received.push(event); return Promise.resolve(); },
        };
        stage.actor('Alice');

        const event = stepFinished();
        photographer.notifyOf(event);

        expect(received).to.deep.equal([ event ]);
    });

    function stepFinished(): StepFinished {
        return new StepFinished(
            new CorrelationId('scene'),
            CorrelationId.create(),
            new ActivityDetails(new Name('Given something'), { fileName: 'a.ts', lineNumber: 1, columnNumber: 1 } as any),
            new ExecutionSuccessful(),
        );
    }
});

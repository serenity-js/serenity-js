import 'mocha';

import { EventRecorder, expect } from '@integration/testing-tools';
import { Duration } from '@serenity-js/core';
import {
    ActivityRelatedArtifactGenerated,
    ActivityStarts,
    SceneFinishes,
    SceneStarts
} from '@serenity-js/core/events';
import { ExecutionSuccessful, Photo } from '@serenity-js/core/model';
import { Stage } from '@serenity-js/core/stage';
import { BrowseTheWeb, Photographer, TakePhotosOfInteractions } from '@serenity-js/web';

import { create } from '../create';
import { defaultCardScenario, Perform, sceneId } from '../fixtures';

describe('Photographer', () => {

    describe('when instructed to take a photo of all interactions and several actors take turns', () => {

        let stage: Stage,
            recorder: EventRecorder;

        beforeEach(() => {
            const testSubject = create(Duration.ofSeconds(10));
            stage = testSubject.stage;
            recorder = testSubject.recorder;

            stage.assign(new Photographer(new TakePhotosOfInteractions(), stage));

            stage.announce(new SceneStarts(sceneId, defaultCardScenario));
        });

        afterEach(async () => {
            stage.announce(new SceneFinishes(sceneId, new ExecutionSuccessful()));
            await stage.waitForNextCue();
        });

        // https://github.com/serenity-js/serenity-js/issues/3641
        it('attaches each photo to the actor who performed the activity, not the one in the spotlight', async () => {
            // Each actor is fetched only once, so the last one fetched (Bob) stays in the spotlight
            const alice = stage.theActorCalled('Alice');
            const bob   = stage.theActorCalled('Bob');

            // Record whose browser is photographed, in order, regardless of whether the runner
            // gives every actor a browser of their own (Playwright) or a shared one (WebdriverIO)
            const browsersPhotographed: string[] = [];
            for (const actor of [ alice, bob ]) {
                const browseTheWeb = BrowseTheWeb.as(actor);
                const currentPage  = browseTheWeb.currentPage.bind(browseTheWeb);

                browseTheWeb.currentPage = async () => {
                    browsersPhotographed.push(actor.name);
                    return currentPage();
                };
            }

            await alice.attemptsTo(Perform.interactionThatSucceeds(1));
            await bob.attemptsTo(Perform.interactionThatSucceeds(2));
            await alice.attemptsTo(Perform.interactionThatSucceeds(3));

            await stage.waitForNextCue();

            const startedBy = new Map<string, string>();
            for (const event of recorder.events) {
                if (event instanceof ActivityStarts) {
                    startedBy.set(event.activityId.value, event.actorName.value);
                }
            }

            const photos = recorder.events.filter(
                (event): event is ActivityRelatedArtifactGenerated =>
                    event instanceof ActivityRelatedArtifactGenerated && event.artifact instanceof Photo
            );

            expect(photos).to.have.lengthOf(3);

            for (const photo of photos) {
                const performedBy = startedBy.get(photo.activityId.value);

                expect(performedBy, `no activity found for photo "${ photo.name.value }"`).to.be.a('string');
                expect(photo.name.value, `photo of an activity performed by ${ performedBy }`)
                    .to.match(new RegExp(`${ performedBy } succeeds`));
            }

            expect(photos.map(photo => startedBy.get(photo.activityId.value))).to.deep.equal([ 'Alice', 'Bob', 'Alice' ]);
            expect(browsersPhotographed).to.deep.equal([ 'Alice', 'Bob', 'Alice' ]);
        });
    });
});

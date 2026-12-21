import type { Actor, Stage } from '@serenity-js/core';
import { LogicError } from '@serenity-js/core';
import type { ActivityFinished, ActivityStarts, DomainEvent } from '@serenity-js/core/events';
import { ActivityRelatedArtifactGenerated, AsyncOperationAborted, AsyncOperationAttempted, AsyncOperationCompleted, AsyncOperationFailed, StepFinished } from '@serenity-js/core/events';
import { CorrelationId, Description, Name, Photo } from '@serenity-js/core/model';

import { BrowseTheWeb } from '../../../../screenplay/index.js';

/**
 * Configures the [`Photographer`](https://serenity-js.org/api/web/class/Photographer/) to take photos, a.k.a. screenshots,
 * of the [`Activity`](https://serenity-js.org/api/core/class/Activity/) performed by the [`Actor`](https://serenity-js.org/api/core/class/Actor/) named on the event
 * when desired conditions are met.
 *
 * @group Stage
 */
export abstract class PhotoTakingStrategy {

    /**
     * Takes a photo of the web browser used by the [`Actor`](https://serenity-js.org/api/core/class/Actor/) who performed the activity.
     *
     * For [`ActivityStarts`](https://serenity-js.org/api/core-events/class/ActivityStarts/) and [`ActivityFinished`](https://serenity-js.org/api/core-events/class/ActivityFinished/),
     * the actor is looked up on the `stage` by the `actorName` recorded on the event.
     * A [`StepFinished`](https://serenity-js.org/api/core-events/class/StepFinished/) event has no single actor,
     * so the actor in the [spotlight](https://serenity-js.org/api/core/function/actorInTheSpotlight/) is photographed instead,
     * but only when the show has started.
     *
     * Custom strategies that used to match [`TaskFinished`](https://serenity-js.org/api/core-events/class/TaskFinished/)
     * to catch the end of a step must now match [`StepFinished`](https://serenity-js.org/api/core-events/class/StepFinished/).
     *
     * #### Learn more
     * - [ActivityStarts](https://serenity-js.org/api/core-events/class/ActivityStarts/)
     * - [ActivityFinished](https://serenity-js.org/api/core-events/class/ActivityFinished/)
     * - [`Stage`](https://serenity-js.org/api/core/class/Stage/)
     *
     * @param event
     *  The event to consider taking a photo of; `StepFinished` is accepted in addition to the activity events
     * @param stage
     *  The Stage used to look up the actor who performed the activity
     */
    async considerTakingPhoto(event: ActivityStarts | ActivityFinished | StepFinished, stage: Stage): Promise<void> {
        if (! this.shouldTakeAPhotoOf(event)) {
            return void 0;
        }

        const actor = this.actorWhoPerformed(event, stage);

        if (! actor) {
            // actor unknown to the stage, abort
            return void 0;
        }

        let browseTheWeb: BrowseTheWeb;

        try {
            browseTheWeb = BrowseTheWeb.as(actor);
        } catch {
            // actor doesn't have a browser, abort
            return void 0;
        }

        const
            id              = CorrelationId.create(),
            nameSuffix      = this.photoNameFor(event);

        stage.announce(new AsyncOperationAttempted(
            new Name(`Photographer:${ this.constructor.name }`),
            new Description(`Taking screenshot of '${ nameSuffix }'...`),
            id,
            stage.currentTime(),
        ));

        try {
            const capabilities  = await browseTheWeb.browserCapabilities();
            const page          = await browseTheWeb.currentPage();
            const screenshot    = await page.takeScreenshot();

            const
                context   = [ capabilities.platformName, capabilities.browserName, capabilities.browserVersion ],
                photoName = this.combinedNameFrom(...context, nameSuffix);

            stage.announce(new ActivityRelatedArtifactGenerated(
                event.sceneId,
                event.activityId,
                photoName,
                Photo.fromBase64(screenshot),
                stage.currentTime(),
            ));

            return stage.announce(new AsyncOperationCompleted(
                id,
                stage.currentTime(),
            ));
        }
        catch (error) {
            if (this.shouldIgnore(error)) {
                stage.announce(new AsyncOperationAborted(
                    new Description(`Aborted taking screenshot of '${ nameSuffix }' because of ${ error.constructor && error.constructor.name }`),
                    id,
                    stage.currentTime(),
                ));
            }
            else {
                stage.announce(new AsyncOperationFailed(error, id, stage.currentTime()));
            }
        }
    }

    private actorWhoPerformed(event: ActivityStarts | ActivityFinished | StepFinished, stage: Stage): Actor | undefined {
        // A step is not performed by a single actor, so photograph the actor in the spotlight, if any
        if (event instanceof StepFinished) {
            return stage.theShowHasStarted()
                ? stage.theActorInTheSpotlight()
                : undefined;
        }

        return stage.existingActorCalled(event.actorName.value);
    }

    protected abstract shouldTakeAPhotoOf(event: DomainEvent): boolean;

    protected abstract photoNameFor(event: DomainEvent): string;

    private combinedNameFrom(...parts: string[]): Name {
        return new Name(parts.filter(v => !! v).join('-'));
    }

    private shouldIgnore(error: Error) {
        return error instanceof LogicError
            || (error.name && error.name === LogicError.name);
    }
}

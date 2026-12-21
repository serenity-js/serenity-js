import type { DomainEventQueue } from '@serenity-js/core';
import type { DomainEvent } from '@serenity-js/core/events';
import {
    ActivityFinished,
    ActivityRelatedArtifactArchived,
    ActivityRelatedArtifactGenerated,
    ActivityStarts,
    ActorEntersStage,
    ActorSpotlighted,
    ActorStageExitStarts,
    BusinessRuleDetected,
    FeatureNarrativeDetected,
    SceneBackgroundDetected,
    SceneDescriptionDetected,
    SceneFinished,
    SceneStarts,
    SceneTagged,
    StepFinished,
    StepStarts,
    TestRunnerDetected,
} from '@serenity-js/core/events';
import { match } from 'tiny-types';

import type { SerenityBDD4ReportSchema } from '../../serenity-bdd-report-schema';
import { EventQueueProcessor } from '../EventQueueProcessor';
import type { SerenityBDDReportContext } from '../SerenityBDDReportContext';
import {
    activityFinished,
    activityStarted,
    executionFinishedAt,
    executionFinishedWith,
    executionStartedAt,
    reportIdIncluding,
    scenarioDetailsOf
} from '../transformations';
import { SingleSceneReportContext } from './SingleSceneReportContext';

/**
 * @package
 */
export class SingleSceneEventQueueProcessor extends EventQueueProcessor {

    supports(queue: DomainEventQueue): boolean {
        return queue
            && queue.first() instanceof SceneStarts;
    }

    process(queue: DomainEventQueue): SerenityBDD4ReportSchema {
        return queue.reduce((context, event) =>
            match<DomainEvent, SingleSceneReportContext>(event)
                .when(SceneStarts,                      this.onSceneStarts(context))
                .when(ActorEntersStage,                 this.onActorEntersStage(context))
                .when(ActorSpotlighted,                 this.onActorSpotlighted(context))
                .when(ActorStageExitStarts,             this.onActorStageExitStarts(context))
                .when(FeatureNarrativeDetected,         this.onFeatureNarrativeDetected(context))
                .when(SceneBackgroundDetected,          this.onSceneBackgroundDetected(context))
                .when(SceneDescriptionDetected,         this.onSceneDescriptionDetected(context))
                .when(BusinessRuleDetected,             this.onBusinessRuleDetected(context))
                .when(TestRunnerDetected,               this.onTestRunnerDetected(context))
                .when(SceneTagged,                      this.onSceneTagged(context))
                .when(ActivityStarts,                   this.onActivityStarts(context))
                .when(ActivityFinished,                 this.onActivityFinished(context))
                .when(StepStarts,                       this.onActivityStarts(context))
                .when(StepFinished,                     this.onActivityFinished(context))
                .when(ActivityRelatedArtifactGenerated, this.onActivityRelatedArtifactGenerated(context))
                .when(ActivityRelatedArtifactArchived,  this.onActivityRelatedArtifactArchived(context))
                .when(SceneFinished,                    this.onSceneFinished(context))
                .else(() => context),
            new SingleSceneReportContext(this.requirementsHierarchy)  // eslint-disable-line @stylistic/indent
        ).build();
    }

    private onSceneStarts(report: SerenityBDDReportContext) {
        return (event: SceneStarts) =>
            report
                .with(reportIdIncluding(event.details.category.value, event.details.name.value))
                .with(scenarioDetailsOf(event.details))
                .with(executionStartedAt(event.timestamp));
    }

    private onActivityStarts(report: SerenityBDDReportContext) {
        return (event: ActivityStarts | StepStarts) =>
            report
                .with(activityStarted(event.activityId, event.details.name, event.timestamp))
    }

    private onActivityFinished(report: SerenityBDDReportContext) {
        return (event: ActivityFinished | StepFinished) =>
            report
                .with(activityFinished(event.activityId, event.details.name, event.outcome, event.timestamp))
    }

    private onSceneFinished(report: SerenityBDDReportContext) {
        return (event: SceneFinished) =>
            report
                .with(executionFinishedWith(event.outcome))
                .with(executionFinishedAt(event.timestamp))
    }
}

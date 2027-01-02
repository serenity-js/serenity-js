import type { Stage, StageCrewMember, StageCrewMemberBuilder, StageCrewMemberBuilderDependencies } from '@serenity-js/core';
import * as events from '@serenity-js/core/events';
import { ArbitraryTag } from '@serenity-js/core/model';

/**
 * Builds a stage crew member that tags each scene with the name of the test runner that runs it,
 * prefixed with `tagName`, as in `playwright-mocha`
 */
export class TestRunnerTagger implements StageCrewMemberBuilder<StageCrewMember> {

    static fromJSON(tagName: string): TestRunnerTagger {
        return new TestRunnerTagger(tagName);
    }

    constructor(private readonly tagName: string) {
    }

    build({ stage }: StageCrewMemberBuilderDependencies): StageCrewMember {
        return new TestRunnerTags(this.tagName, stage);
    }
}

class TestRunnerTags implements StageCrewMember {

    constructor(
        private readonly tagName: string,
        private readonly stage: Stage,
    ) {
    }

    assignedTo(stage: Stage): StageCrewMember {
        return new TestRunnerTags(this.tagName, stage);
    }

    notifyOf(event: events.DomainEvent): void {
        if (event instanceof events.TestRunnerDetected) {
            this.stage.announce(
                new events.SceneTagged(
                    this.stage.currentSceneId(),
                    new ArbitraryTag(`${this.tagName}-${ event.name.value }`),
                    this.stage.currentTime()
                )
            );
        }
    }
}

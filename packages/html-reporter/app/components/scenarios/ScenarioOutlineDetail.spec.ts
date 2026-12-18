import { Ensure, equals, includes, isPresent } from '@serenity-js/assertions';
import { describe, it } from '@serenity-js/playwright-test';
import { By, Click, ExecuteScript, LastScriptExecution, PageElement } from '@serenity-js/web';

import { minimalData } from '../../../spec/app/data-factories.js';
import { PhotoStrip } from '../../../src/serenity/scenarios/PhotoStrip.serenity.js';
import { ScenarioDetailView } from '../../../src/serenity/scenarios/ScenarioDetailView.serenity.js';

/**
 * One run of a Scenario Outline with a passing and a failing example, each with a screenshot.
 * As in the report, the outline's steps live in its examples, and its top-level activities are empty.
 */
function outlineRun({ run, timestamp, failingUsername }: { run: string; timestamp: string; failingUsername: string }) {
    const at = (offsetMs: number) => new Date(new Date(timestamp).getTime() + offsetMs).toISOString();

    const example = (username: string, outcome: string, offsetMs: number) => ({
        name: 'Examples',
        values: { username },
        outcome,
        duration: 1000,
        activities: [{
            name: `she logs in using "${ username }"`,
            outcome,
            duration: 1000,
            startedAt: at(offsetMs),
            children: [],
            artifacts: [{ path: `test-runs/${ run }/${ username }.png`, type: 'screenshot' }],
        }],
    });

    return {
        outcome: 'FAILURE',
        run: `#${ run }`,
        timestamp,
        startedAt: timestamp,
        duration: 2000,
        activities: [],
        scenarioOutline: {
            template: 'When she logs in using "<username>"',
            parameters: [
                example('tomsmith', 'SUCCESS', 500),
                example(failingUsername, 'FAILURE', 2000),
            ],
        },
    };
}

/**
 * A Scenario Outline that ran twice. The earlier run's failing example used a different username,
 * so the two runs' steps and screenshots can be told apart.
 */
function outlineWithHistory() {
    const run42 = outlineRun({ run: '42', timestamp: '2024-06-14T10:00:00.000Z', failingUsername: 'mallory' });
    const run43 = outlineRun({ run: '43', timestamp: '2024-06-15T14:30:00.000Z', failingUsername: 'foobar' });

    return minimalData({
        scenarios: [{
            name: 'Verifying the authentication outcome', category: 'Authentication', outcome: 'FAILURE', duration: 2000,
            startedAt: run43.startedAt,
            source: { path: 'features/outline.feature', line: 6 },
            tags: [],
            activities: [],
            scenarioOutline: run43.scenarioOutline,
            executionHistory: [run42, run43],
        }],
        history: [
            failedRunSummary(run42.timestamp, run42.run),
            failedRunSummary(run43.timestamp, run43.run),
        ],
    });
}

/**
 * A Scenario Outline whose passing and failing examples have a step of the same name, each with its own screenshot.
 */
function outlineWithRepeatedStepNames() {
    const timestamp = '2024-06-15T14:30:00.000Z';
    const run = outlineRun({ run: '43', timestamp, failingUsername: 'foobar' });

    const scenarioOutline = {
        ...run.scenarioOutline,
        parameters: run.scenarioOutline.parameters.map(example => ({
            ...example,
            activities: example.activities.map(activity => ({ ...activity, name: 'she sees the dashboard' })),
        })),
    };

    return minimalData({
        scenarios: [{
            name: 'Verifying the authentication outcome', category: 'Authentication', outcome: 'FAILURE', duration: 2000,
            startedAt: timestamp,
            source: { path: 'features/outline.feature', line: 6 },
            tags: [],
            activities: [],
            scenarioOutline,
            executionHistory: [{ ...run, scenarioOutline }],
        }],
        history: [
            failedRunSummary(timestamp, run.run),
        ],
    });
}

function failedRunSummary(timestamp: string, label: string) {
    return {
        timestamp, label,
        outcomes: { passed: 0, failed: 1, pending: 0, skipped: 0, compromised: 0, error: 0 },
        duration: 2000, slowest: 2000, fastest: 2000, average: 2000,
    };
}

const SCENARIO_ID = 'features/outline.feature:6';
const RUN_42_TIMESTAMP = '2024-06-14T10:00:00.000Z';

// The story mounts when its view is first used, so tests check the view is present before using this page-level object
const photoStrip = new PhotoStrip(PageElement.located(By.css('[data-testid="photo-strip"]')).describedAs('photo strip'));

describe('ScenarioDetailView — Scenario Outline', () => {

    describe('when viewing the latest run', () => {

        it('shows the screenshots of every example', async ({ story, actor }) => {
            const view = story('components/scenarios/ScenarioDetailView/Default', { ...outlineWithHistory(), scenarioId: SCENARIO_ID }).as(ScenarioDetailView);

            await actor.attemptsTo(
                Ensure.that(view, isPresent()),
                Ensure.that(photoStrip.captions(), equals([
                    'she logs in using "tomsmith"',
                    'she logs in using "foobar"',
                ])),
            );
        });

        // The camera icon has no interaction object yet, so it's clicked directly
        it("selects the failing step's screenshot when its camera icon is clicked", async ({ story, actor }) => {
            const view = story('components/scenarios/ScenarioDetailView/Default', { ...outlineWithHistory(), scenarioId: SCENARIO_ID }).as(ScenarioDetailView);

            await actor.attemptsTo(
                Ensure.that(view, isPresent()),
                Click.on(PageElement.located(By.css('[title="View screenshot"]')).describedAs('camera icon of the failing step')),
                ExecuteScript.sync('return window.location.hash'),
                Ensure.that(LastScriptExecution.result<string>(), includes('photo=1')),
            );
        });

        // The camera icon has no interaction object yet, so it's clicked directly
        it("selects the failing step's own screenshot when another example has a step of the same name", async ({ story, actor }) => {
            const view = story('components/scenarios/ScenarioDetailView/Default', { ...outlineWithRepeatedStepNames(), scenarioId: SCENARIO_ID }).as(ScenarioDetailView);

            await actor.attemptsTo(
                Ensure.that(view, isPresent()),
                Click.on(PageElement.located(By.css('[title="View screenshot"]')).describedAs('camera icon of the failing step')),
                ExecuteScript.sync('return window.location.hash'),
                Ensure.that(LastScriptExecution.result<string>(), includes('photo=1')),
            );
        });
    });

    describe('when viewing an earlier run', () => {

        it('shows the steps of that run', async ({ story, actor }) => {
            const view = story('components/scenarios/ScenarioDetailView/Default', { ...outlineWithHistory(), scenarioId: `${ SCENARIO_ID }?run=${ RUN_42_TIMESTAMP }` }).as(ScenarioDetailView);

            await actor.attemptsTo(
                Ensure.that(view.activityTreeText(), includes('she logs in using "mallory"')),
            );
        });

        it('shows the screenshots of that run', async ({ story, actor }) => {
            const view = story('components/scenarios/ScenarioDetailView/Default', { ...outlineWithHistory(), scenarioId: `${ SCENARIO_ID }?run=${ RUN_42_TIMESTAMP }` }).as(ScenarioDetailView);

            await actor.attemptsTo(
                Ensure.that(view, isPresent()),
                Ensure.that(photoStrip.captions(), equals([
                    'she logs in using "tomsmith"',
                    'she logs in using "mallory"',
                ])),
            );
        });

        it('measures screenshot times from when the scenario started in that run', async ({ story, actor }) => {
            const view = story('components/scenarios/ScenarioDetailView/Default', { ...outlineWithHistory(), scenarioId: `${ SCENARIO_ID }?run=${ RUN_42_TIMESTAMP }` }).as(ScenarioDetailView);

            await actor.attemptsTo(
                Ensure.that(view, isPresent()),
                Ensure.that(photoStrip.timeOffsets(), equals([ '+500ms', '+2.0s' ])),
            );
        });
    });
});

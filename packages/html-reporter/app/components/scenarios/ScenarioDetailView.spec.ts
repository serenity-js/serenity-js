import { Ensure, equals, includes, isPresent } from '@serenity-js/assertions';
import { describe, it } from '@serenity-js/playwright-test';
import { By, PageElement } from '@serenity-js/web';

import { minimalData } from '../../../spec/app/data-factories.js';
import { PhotoStrip } from '../../../src/serenity/scenarios/PhotoStrip.serenity.js';
import { ScenarioDetailView } from '../../../src/serenity/scenarios/ScenarioDetailView.serenity.js';

describe('ScenarioDetailView interaction object', () => {

    it('displays the scenario name', async ({ story, actor }) => {
        const data = minimalData({
            scenarios: [
                {
                    name: 'Checkout flow', category: 'E2E', outcome: 'SUCCESS', duration: 500,
                    startedAt: '2024-06-15T14:30:00.000Z',
                    source: { path: 'spec/a.spec.ts' },
                    tags: [], activities: [], executionHistory: [],
                },
            ],
        });
        const view = story('components/scenarios/ScenarioDetailView/Default', { ...data, scenarioId: 'spec/a.spec.ts:Checkout flow' }).as(ScenarioDetailView);

        await actor.attemptsTo(
            Ensure.that(view.scenarioName(), equals('Checkout flow')),
        );
    });

    it('shows error block when the scenario has an error', async ({ story, actor }) => {
        const data = minimalData({
            scenarios: [
                {
                    name: 'Failing test', category: 'Suite', outcome: 'FAILURE', duration: 200,
                    startedAt: '2024-06-15T14:30:00.000Z',
                    source: { path: 'spec/b.spec.ts', line: 5 },
                    tags: [], activities: [], executionHistory: [],
                    error: { name: 'AssertionError', message: 'Expected 1 to equal 2', stack: 'at line 5' },
                },
            ],
        });
        const view = story('components/scenarios/ScenarioDetailView/Default', { ...data, scenarioId: 'spec/b.spec.ts:5' }).as(ScenarioDetailView);

        await actor.attemptsTo(
            Ensure.that(view.hasError(), equals(true)),
            Ensure.that(view.errorBlock().name(), equals('AssertionError')),
            Ensure.that(view.errorBlock().message(), equals('Expected 1 to equal 2')),
        );
    });

    it('hides error block when the scenario has no error', async ({ story, actor }) => {
        const data = minimalData({
            scenarios: [
                {
                    name: 'Passing test', category: 'Suite', outcome: 'SUCCESS', duration: 100,
                    startedAt: '2024-06-15T14:30:00.000Z',
                    source: { path: 'spec/a.spec.ts' },
                    tags: [], activities: [], executionHistory: [],
                },
            ],
        });
        const view = story('components/scenarios/ScenarioDetailView/Default', { ...data, scenarioId: 'spec/a.spec.ts:Passing test' }).as(ScenarioDetailView);

        await actor.attemptsTo(
            Ensure.that(view.hasError(), equals(false)),
        );
    });

    it('can find an activity by name and read its outcome', async ({ story, actor }) => {
        const data = minimalData({
            scenarios: [
                {
                    name: 'Test D', category: 'Suite', outcome: 'FAILURE', duration: 400,
                    startedAt: '2024-06-15T14:30:00.000Z',
                    source: { path: 'spec/b.spec.ts', line: 5 },
                    tags: [],
                    activities: [
                        { name: 'enters expired card details', outcome: 'SUCCESS', duration: 100, type: 'Interaction', children: [] },
                        { name: 'submits the payment', outcome: 'FAILURE', duration: 200, type: 'Interaction', children: [] },
                    ],
                    executionHistory: [
                        { outcome: 'SUCCESS', run: '#41' },
                        { outcome: 'FAILURE', run: '#42' },
                    ],
                    error: { name: 'AssertionError', message: 'Payment rejected', stack: '' },
                },
            ],
        });
        const view = story('components/scenarios/ScenarioDetailView/Default', { ...data, scenarioId: 'spec/b.spec.ts:5' }).as(ScenarioDetailView);

        await actor.attemptsTo(
            Ensure.that(view.activityCalled('submits the payment').outcome(), equals('FAILURE')),
        );
    });

    it('can count execution history dots', async ({ story, actor }) => {
        const data = minimalData({
            scenarios: [
                {
                    name: 'Test D', category: 'Suite', outcome: 'FAILURE', duration: 400,
                    startedAt: '2024-06-15T14:30:00.000Z',
                    source: { path: 'spec/b.spec.ts', line: 5 },
                    tags: [],
                    activities: [
                        { name: 'submits the payment', outcome: 'FAILURE', duration: 200, type: 'Interaction', children: [] },
                    ],
                    executionHistory: [
                        { outcome: 'SUCCESS', run: '#41', timestamp: '2024-06-14T10:00:00.000Z' },
                        { outcome: 'FAILURE', run: '#42', timestamp: '2024-06-15T14:30:00.000Z' },
                    ],
                    error: { name: 'AssertionError', message: 'Payment rejected', stack: '' },
                },
            ],
            history: [
                { timestamp: '2024-06-14T10:00:00.000Z', label: '#41', outcomes: { passed: 1, failed: 0, pending: 0, skipped: 0, compromised: 0, error: 0 }, duration: 100, slowest: 100, fastest: 100, average: 100 },
                { timestamp: '2024-06-15T14:30:00.000Z', label: '#42', outcomes: { passed: 0, failed: 1, pending: 0, skipped: 0, compromised: 0, error: 0 }, duration: 400, slowest: 400, fastest: 400, average: 400 },
            ],
        });
        const view = story('components/scenarios/ScenarioDetailView/Default', { ...data, scenarioId: 'spec/b.spec.ts:5' }).as(ScenarioDetailView);

        await actor.attemptsTo(
            Ensure.that(view.executionHistoryDotCount(), equals(2)),
        );
    });

    it('counts screenshots in the photo strip', async ({ story, actor }) => {
        const data = {
            scenarios: [{
                id: 'test-photos', name: 'Test with photos', category: 'Suite', outcome: 'FAILURE', duration: 400,
                startedAt: '2024-06-15T14:30:00.000Z',
                source: { path: 'spec/photos.spec.ts' },
                tags: [],
                activities: [
                    {
                        name: 'clicks the button', outcome: 'SUCCESS', duration: 100, type: 'Interaction', children: [],
                        startedAt: '2024-06-15T14:30:00.100Z',
                        artifacts: [{ path: 'screenshots/1.png' }],
                    },
                    {
                        name: 'sees the result', outcome: 'FAILURE', duration: 200, type: 'Interaction', children: [],
                        startedAt: '2024-06-15T14:30:00.200Z',
                        artifacts: [{ path: 'screenshots/2.png' }],
                    },
                ],
                executionHistory: [],
                error: { name: 'AssertionError', message: 'Expected result', stack: '' },
            }],
            history: [
                { timestamp: '2024-06-15T14:30:00.000Z', label: '#42', outcomes: { passed: 0, failed: 1, pending: 0, skipped: 0, compromised: 0, error: 0 }, duration: 400, slowest: 400, fastest: 400, average: 400 },
            ],
        };
        const view = story('components/scenarios/ScenarioDetailView/Default', { ...data, scenarioId: 'test-photos', specDirectory: '' }).as(ScenarioDetailView);

        await actor.attemptsTo(
            Ensure.that(view.photoStripCount(), equals(2)),
        );
    });
});

describe('ScenarioDetailView — copy source location', () => {

    it('has a copy source location button', async ({ story, actor }) => {
        const data = minimalData({
            scenarios: [
                {
                    name: 'Test D', category: 'Suite', outcome: 'FAILURE', duration: 400,
                    startedAt: '2024-06-15T14:30:00.000Z',
                    source: { path: 'spec/b.spec.ts', line: 42 },
                    tags: [],
                    activities: [
                        { name: 'step one', outcome: 'FAILURE', duration: 200, type: 'Interaction', children: [] },
                    ],
                    executionHistory: [],
                    error: { name: 'Error', message: 'something failed', stack: '' },
                },
            ],
        });
        const view = story('components/scenarios/ScenarioDetailView/Default', { ...data, scenarioId: 'spec/b.spec.ts:42' }).as(ScenarioDetailView);

        await actor.attemptsTo(
            Ensure.that(view.hasCopySourceButton(), equals(true)),
        );
    });
});

describe('ScenarioDetailView — retry attempt switching', () => {

    it('can switch between retry attempts', async ({ story, actor }) => {
        const data = scenarioWithMixedRetryHistory();
        const view = story('components/scenarios/ScenarioDetailView/Default', { ...data, scenarioId: 'spec/retried.spec.ts:8' }).as(ScenarioDetailView);

        await actor.attemptsTo(
            view.switchToAttempt(2),
            Ensure.that(view.hasError(), equals(true)),
        );
    });
});

/**
 * Builds a ReportData fixture for a scenario with mixed retry history.
 *
 * The scenario has two runs:
 * - Run #41: failed without retries (simple failure)
 * - Run #42: retried twice, succeeded on 3rd attempt
 *
 * The builder derives `scenario.attempts` and `scenario.retries` from
 * the latest execution history entry, matching how the real aggregator works.
 */
function scenarioWithMixedRetryHistory() {
    const run1Entry = {
        outcome: 'FAILURE', run: '#41',
        timestamp: '2024-06-14T10:00:00.000Z',
        duration: 200,
        activities: [{ name: 'step from run 1', outcome: 'FAILURE', duration: 200, children: [] }],
        error: { name: 'Error', message: 'run 1 failed' },
    };

    const run2Attempts = [
        { attemptNumber: 1, outcome: 'FAILURE', duration: 200, activities: [{ name: 'attempt 1 step', outcome: 'FAILURE', duration: 200, children: [] }], error: { name: 'Error', message: 'attempt 1 failed' } },
        { attemptNumber: 2, outcome: 'FAILURE', duration: 180, activities: [{ name: 'attempt 2 step', outcome: 'FAILURE', duration: 180, children: [] }], error: { name: 'Error', message: 'attempt 2 failed' } },
        { attemptNumber: 3, outcome: 'SUCCESS', duration: 150, activities: [{ name: 'attempt 3 step', outcome: 'SUCCESS', duration: 150, children: [] }] },
    ];

    const run2Entry = {
        outcome: 'SUCCESS', run: '#42',
        timestamp: '2024-06-15T14:30:00.000Z',
        duration: 500,
        activities: [{ name: 'final step', outcome: 'SUCCESS', duration: 150, children: [] }],
        retries: 2,
        attempts: run2Attempts,
    };

    // Scenario-level fields mirror the latest run (run #42)
    return minimalData({
        scenarios: [
            {
                name: 'retried test', category: 'Suite', outcome: 'SUCCESS', duration: 150,
                startedAt: '2024-06-15T14:30:00.000Z',
                source: { path: 'spec/retried.spec.ts', line: 8 },
                tags: [],
                activities: run2Attempts[run2Attempts.length - 1].activities,
                executionHistory: [run1Entry, run2Entry],
                retries: run2Entry.retries,
                attempts: run2Entry.attempts,
            },
        ],
        history: [
            {
                timestamp: '2024-06-14T10:00:00.000Z', label: '#41',
                outcomes: { passed: 0, failed: 1, pending: 0, skipped: 0, compromised: 0, error: 0 },
                duration: 200, slowest: 200, fastest: 200, average: 200,
            },
            {
                timestamp: '2024-06-15T14:30:00.000Z', label: '#42',
                outcomes: { passed: 1, failed: 0, pending: 0, skipped: 0, compromised: 0, error: 0 },
                duration: 500, slowest: 500, fastest: 500, average: 500,
            },
        ],
    });
}

const SCENARIO_ID = 'spec/retried.spec.ts:8';
const RUN_1_TIMESTAMP = '2024-06-14T10:00:00.000Z';

describe('ScenarioDetailView — per-run retry tabs', () => {

    describe('when viewing the latest run (retried)', () => {

        it('shows attempt tabs', async ({ story, actor }) => {
            const data = scenarioWithMixedRetryHistory();
            const view = story('components/scenarios/ScenarioDetailView/Default', { ...data, scenarioId: SCENARIO_ID }).as(ScenarioDetailView);

            await actor.attemptsTo(
                Ensure.that(view.retryTabCount(), equals(3)),
                Ensure.that(view.firstRetryTabLabel(), includes('Attempt 1')),
                Ensure.that(view.lastRetryTabLabel(), includes('Attempt 3')),
            );
        });

        it('displays the scenario duration', async ({ story, actor }) => {
            const data = scenarioWithMixedRetryHistory();
            const view = story('components/scenarios/ScenarioDetailView/Default', { ...data, scenarioId: SCENARIO_ID }).as(ScenarioDetailView);

            await actor.attemptsTo(
                Ensure.that(view.metaText(), includes('150ms')),
            );
        });

        it('switches activity tree when clicking attempt tabs', async ({ story, actor }) => {
            const data = scenarioWithMixedRetryHistory();
            const view = story('components/scenarios/ScenarioDetailView/Default', { ...data, scenarioId: SCENARIO_ID }).as(ScenarioDetailView);

            await actor.attemptsTo(
                Ensure.that(view.activityTreeText(), includes('attempt 1 step')),
                view.switchToAttempt(3),
                Ensure.that(view.activityTreeText(), includes('attempt 3 step')),
            );
        });
    });

    describe('when viewing a historical run that was not retried', () => {

        it('hides attempt tabs', async ({ story, actor }) => {
            const data = scenarioWithMixedRetryHistory();
            const view = story('components/scenarios/ScenarioDetailView/Default', { ...data, scenarioId: `${SCENARIO_ID}?run=${RUN_1_TIMESTAMP}` }).as(ScenarioDetailView);

            await actor.attemptsTo(
                Ensure.that(view.retryTabCount(), equals(0)),
            );
        });

        it('displays the historical run duration', async ({ story, actor }) => {
            const data = scenarioWithMixedRetryHistory();
            const view = story('components/scenarios/ScenarioDetailView/Default', { ...data, scenarioId: `${SCENARIO_ID}?run=${RUN_1_TIMESTAMP}` }).as(ScenarioDetailView);

            await actor.attemptsTo(
                Ensure.that(view.metaText(), includes('200ms')),
            );
        });

        it('shows activities from the historical run', async ({ story, actor }) => {
            const data = scenarioWithMixedRetryHistory();
            const view = story('components/scenarios/ScenarioDetailView/Default', { ...data, scenarioId: `${SCENARIO_ID}?run=${RUN_1_TIMESTAMP}` }).as(ScenarioDetailView);

            await actor.attemptsTo(
                Ensure.that(view.activityTreeText(), includes('step from run 1')),
            );
        });

        it('shows error block from the historical run', async ({ story, actor }) => {
            const data = scenarioWithMixedRetryHistory();
            const view = story('components/scenarios/ScenarioDetailView/Default', { ...data, scenarioId: `${SCENARIO_ID}?run=${RUN_1_TIMESTAMP}` }).as(ScenarioDetailView);

            await actor.attemptsTo(
                Ensure.that(view.errorBlock().message(), includes('run 1 failed')),
            );
        });
    });
});

/**
 * Builds fixture data for a scenario that ran in some of three test runs:
 * - Run #41: the scenario did not exist yet
 * - Run #42: passed, recorded `video-42.webm`
 * - Run #43: passed, recorded `video-43.webm`, which is also the scenario's latest video
 *
 * The scenario's execution history has fewer entries than the report's history,
 * matching how the aggregator omits runs the scenario wasn't part of.
 */
function scenarioWithVideoHistory({ run42RecordedVideo = true }: { run42RecordedVideo?: boolean } = {}) {
    const run42Entry = {
        outcome: 'SUCCESS', run: '#42',
        timestamp: '2024-06-14T10:00:00.000Z',
        duration: 200,
        activities: [{ name: 'step from run 42', outcome: 'SUCCESS', duration: 200, children: [] }],
        ...(run42RecordedVideo ? { video: 'test-runs/42/video-42.webm' } : {}),
    };

    const run43Entry = {
        outcome: 'SUCCESS', run: '#43',
        timestamp: '2024-06-15T14:30:00.000Z',
        duration: 150,
        activities: [{ name: 'step from run 43', outcome: 'SUCCESS', duration: 150, children: [] }],
        video: 'test-runs/43/video-43.webm',
    };

    return minimalData({
        scenarios: [
            {
                name: 'recorded test', category: 'Suite', outcome: 'SUCCESS', duration: 150,
                startedAt: '2024-06-15T14:30:00.000Z',
                source: { path: 'spec/recorded.spec.ts', line: 4 },
                tags: [],
                activities: run43Entry.activities,
                executionHistory: [run42Entry, run43Entry],
                video: run43Entry.video,
            },
        ],
        history: [
            passedRunSummary('2024-06-13T09:00:00.000Z', '#41', 100),
            passedRunSummary('2024-06-14T10:00:00.000Z', '#42', 200),
            passedRunSummary('2024-06-15T14:30:00.000Z', '#43', 150),
        ],
    });
}

function passedRunSummary(timestamp: string, label: string, duration: number) {
    return {
        timestamp, label,
        outcomes: { passed: 1, failed: 0, pending: 0, skipped: 0, compromised: 0, error: 0 },
        duration, slowest: duration, fastest: duration, average: duration,
    };
}

const RECORDED_SCENARIO_ID = 'spec/recorded.spec.ts:4';
const RUN_42_TIMESTAMP = '2024-06-14T10:00:00.000Z';

describe('ScenarioDetailView — historical run video', () => {

    it('plays the video of the latest run by default', async ({ story, actor }) => {
        const data = scenarioWithVideoHistory();
        const view = story('components/scenarios/ScenarioDetailView/Default', { ...data, scenarioId: RECORDED_SCENARIO_ID }).as(ScenarioDetailView);

        await actor.attemptsTo(
            Ensure.that(view.videoSource(), equals('test-runs/43/video-43.webm')),
        );
    });

    it('plays the video of the selected historical run', async ({ story, actor }) => {
        const data = scenarioWithVideoHistory();
        const view = story('components/scenarios/ScenarioDetailView/Default', { ...data, scenarioId: `${RECORDED_SCENARIO_ID}?run=${RUN_42_TIMESTAMP}` }).as(ScenarioDetailView);

        await actor.attemptsTo(
            Ensure.that(view.videoSource(), equals('test-runs/42/video-42.webm')),
        );
    });

    it('shows the activities of the selected run when the scenario is missing from earlier runs', async ({ story, actor }) => {
        const data = scenarioWithVideoHistory();
        const view = story('components/scenarios/ScenarioDetailView/Default', { ...data, scenarioId: `${RECORDED_SCENARIO_ID}?run=${RUN_42_TIMESTAMP}` }).as(ScenarioDetailView);

        await actor.attemptsTo(
            Ensure.that(view.activityTreeText(), includes('step from run 42')),
        );
    });

    it('hides the video player when the selected historical run has no recording', async ({ story, actor }) => {
        const data = scenarioWithVideoHistory({ run42RecordedVideo: false });
        const view = story('components/scenarios/ScenarioDetailView/Default', { ...data, scenarioId: `${RECORDED_SCENARIO_ID}?run=${RUN_42_TIMESTAMP}` }).as(ScenarioDetailView);

        await actor.attemptsTo(
            Ensure.that(view.hasVideo(), equals(false)),
        );
    });

    describe('when switching runs in a mounted view', () => {

        // Execution history items, ordered oldest first. Run #41 has no entry, as the scenario didn't exist yet.
        const RUN_42 = 0;
        const RUN_43 = 1;

        it('plays the video of each run selected', async ({ story, actor }) => {
            const data = scenarioWithVideoHistory();
            const view = story('components/scenarios/ScenarioDetailView/WithRouting', { ...data, scenarioId: RECORDED_SCENARIO_ID }).as(ScenarioDetailView);

            await actor.attemptsTo(
                Ensure.that(view.videoSource(), equals('test-runs/43/video-43.webm')),

                view.executionHistory().clickRun(RUN_42),
                Ensure.that(view.videoSource(), equals('test-runs/42/video-42.webm')),

                view.executionHistory().clickRun(RUN_43),
                Ensure.that(view.videoSource(), equals('test-runs/43/video-43.webm')),
            );
        });

        it('removes the video player when the selected run has no recording, and restores it for a run that has one', async ({ story, actor }) => {
            const data = scenarioWithVideoHistory({ run42RecordedVideo: false });
            const view = story('components/scenarios/ScenarioDetailView/WithRouting', { ...data, scenarioId: RECORDED_SCENARIO_ID }).as(ScenarioDetailView);

            await actor.attemptsTo(
                Ensure.that(view.hasVideo(), equals(true)),

                view.executionHistory().clickRun(RUN_42),
                Ensure.that(view.hasVideo(), equals(false)),

                view.executionHistory().clickRun(RUN_43),
                Ensure.that(view.videoSource(), equals('test-runs/43/video-43.webm')),
            );
        });
    });
});

describe('ScenarioDetailView — screenshots of an earlier run', () => {

    // The story mounts when its view is first used, so the test checks the view is present before using this page-level object
    const photoStrip = new PhotoStrip(PageElement.located(By.css('[data-testid="photo-strip"]')).describedAs('photo strip'));

    it('measures screenshot times from when the scenario started in that run', async ({ story, actor }) => {
        const screenshotAt = (startedAt: string) => [{
            name: 'she logs in', outcome: 'SUCCESS', duration: 100,
            startedAt, children: [], artifacts: [{ path: 'test-runs/run/login.png', type: 'screenshot' }],
        }];

        const data = minimalData({
            scenarios: [{
                name: 'logging in', category: 'Suite', outcome: 'SUCCESS', duration: 1000,
                startedAt: '2024-06-15T14:30:00.000Z',
                source: { path: 'spec/login.spec.ts', line: 3 },
                tags: [],
                activities: screenshotAt('2024-06-15T14:30:00.300Z'),
                executionHistory: [
                    { outcome: 'SUCCESS', run: '#42', timestamp: RUN_42_TIMESTAMP, startedAt: '2024-06-14T10:00:05.000Z', duration: 1000, activities: screenshotAt('2024-06-14T10:00:05.700Z') },
                    { outcome: 'SUCCESS', run: '#43', timestamp: '2024-06-15T14:30:00.000Z', startedAt: '2024-06-15T14:30:00.000Z', duration: 1000, activities: screenshotAt('2024-06-15T14:30:00.300Z') },
                ],
            }],
            history: [
                passedRunSummary(RUN_42_TIMESTAMP, '#42', 1000),
                passedRunSummary('2024-06-15T14:30:00.000Z', '#43', 1000),
            ],
        });

        const view = story('components/scenarios/ScenarioDetailView/Default', { ...data, scenarioId: `spec/login.spec.ts:3?run=${ RUN_42_TIMESTAMP }` }).as(ScenarioDetailView);

        await actor.attemptsTo(
            Ensure.that(view, isPresent()),
            Ensure.that(photoStrip.timeOffsets(), equals([ '+700ms' ])),
        );
    });
});

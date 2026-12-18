import { expect, test } from '@playwright/test';
import { ExecutionFailedWithAssertionError, ExecutionFailedWithError, ExecutionSuccessful } from '@serenity-js/core/model';

import { buildExecutionHistory, enrichSingleScenario } from '../../../src/cli/aggregation/mapScenarioToReport.js';
import type { RunData, SceneRecord } from '../../../src/cli/model/RunData.js';

function createScene(overrides: Partial<SceneRecord> & { name: string; source: { path: string; line: number } }): SceneRecord {
    return {
        category: 'Suite',
        outcome: { code: ExecutionSuccessful.Code },
        duration: 1000,
        startedAt: '2024-06-15T10:00:00.000Z',
        tags: [],
        activities: [],
        ...overrides,
    } as SceneRecord;
}

function createRun(overrides: Partial<RunData> & { scenes: SceneRecord[] }): RunData {
    return {
        schemaVersion: 1,
        testRunId: 'run-1',
        startedAt: '2024-01-01T00:00:00.000Z',
        finishedAt: '2024-01-01T00:01:00.000Z',
        outcomes: { passed: 1, failed: 0, pending: 0, skipped: 0, compromised: 0, error: 0 },
        tags: [],
        ...overrides,
    } as RunData;
}

test.describe('buildExecutionHistory', () => {

    test('matches a scene across runs by source identity', () => {
        const scene = createScene({ name: 'test A', source: { path: 'spec/a.spec.ts', line: 10 } });
        const run1 = createRun({
            testRunId: 'run-1',
            scenes: [createScene({ name: 'test A', source: { path: 'spec/a.spec.ts', line: 10 } })],
        });
        const run2 = createRun({
            testRunId: 'run-2',
            scenes: [createScene({ name: 'test A', source: { path: 'spec/a.spec.ts', line: 10 } })],
        });

        const history = buildExecutionHistory(scene, [run1, run2]);

        expect(history).toHaveLength(2);
        expect(history[0].outcome).toBe('SUCCESS');
        expect(history[1].outcome).toBe('SUCCESS');
    });

    test('returns empty history when scene is not found in any run', () => {
        const scene = createScene({ name: 'test missing', source: { path: 'spec/b.spec.ts', line: 99 } });
        const run1 = createRun({
            testRunId: 'run-1',
            scenes: [createScene({ name: 'test A', source: { path: 'spec/a.spec.ts', line: 10 } })],
        });

        const history = buildExecutionHistory(scene, [run1]);

        expect(history).toHaveLength(0);
    });

    test('disambiguates dynamically-generated tests sharing the same source line', () => {
        const sceneA = createScene({ name: 'should pass for url A', source: { path: 'spec/a.spec.ts', line: 35 } });
        const sceneB = createScene({ name: 'should pass for url B', source: { path: 'spec/a.spec.ts', line: 35 } });

        const historicalRun = createRun({
            testRunId: 'run-1',
            scenes: [
                createScene({ name: 'should pass for url A', source: { path: 'spec/a.spec.ts', line: 35 }, outcome: { code: ExecutionSuccessful.Code } }),
                createScene({ name: 'should pass for url B', source: { path: 'spec/a.spec.ts', line: 35 }, outcome: { code: ExecutionFailedWithAssertionError.Code } }),
            ],
        });

        const historyA = buildExecutionHistory(sceneA, [historicalRun]);
        const historyB = buildExecutionHistory(sceneB, [historicalRun]);

        // Each scene should match its own counterpart, not both match the same one
        expect(historyA).toHaveLength(1);
        expect(historyB).toHaveLength(1);
        expect(historyA[0].outcome).toBe('SUCCESS');
        expect(historyB[0].outcome).toBe('FAILURE');
    });

    test('matches the single candidate when historical run has only one test at the colliding line', () => {
        // Latest run has 2 dynamic tests at line 35, but historical run had only 1.
        // Both current scenes match the one historical scene — no ambiguity to resolve.
        const sceneA = createScene({ name: 'should pass for url A', source: { path: 'spec/a.spec.ts', line: 35 } });
        const sceneB = createScene({ name: 'should pass for url B', source: { path: 'spec/a.spec.ts', line: 35 } });

        const historicalRun = createRun({
            testRunId: 'run-1',
            scenes: [
                createScene({ name: 'should pass for url A', source: { path: 'spec/a.spec.ts', line: 35 }, outcome: { code: ExecutionSuccessful.Code } }),
            ],
        });

        const historyA = buildExecutionHistory(sceneA, [historicalRun]);
        const historyB = buildExecutionHistory(sceneB, [historicalRun]);

        expect(historyA).toHaveLength(1);
        expect(historyA[0].outcome).toBe('SUCCESS');
        // sceneB also matches the single historical scene (no collision, backward-compatible)
        expect(historyB).toHaveLength(1);
        expect(historyB[0].outcome).toBe('SUCCESS');
    });

    test('still matches unique scenes at the same line when only one exists per run', () => {
        const scene = createScene({ name: 'unique test', source: { path: 'spec/a.spec.ts', line: 10 } });

        const run = createRun({
            testRunId: 'run-1',
            scenes: [
                createScene({ name: 'unique test', source: { path: 'spec/a.spec.ts', line: 10 } }),
            ],
        });

        const history = buildExecutionHistory(scene, [run]);

        expect(history).toHaveLength(1);
        expect(history[0].outcome).toBe('SUCCESS');
    });

    test('includes error info for failed matches', () => {
        const scene = createScene({ name: 'test A', source: { path: 'spec/a.spec.ts', line: 10 } });

        const run = createRun({
            testRunId: 'run-1',
            scenes: [
                createScene({
                    name: 'test A',
                    source: { path: 'spec/a.spec.ts', line: 10 },
                    outcome: { code: ExecutionFailedWithError.Code },
                    error: { name: 'Error', message: 'something broke', stack: 'stack trace' },
                }),
            ],
        });

        const history = buildExecutionHistory(scene, [run]);

        expect(history).toHaveLength(1);
        expect(history[0].outcome).toBe('ERROR');
        expect(history[0].error).toEqual({ name: 'Error', message: 'something broke', stack: 'stack trace' });
    });

    test('includes the video recorded in each run', () => {
        const scene = createScene({ name: 'test A', source: { path: 'spec/a.spec.ts', line: 10 } });

        const run1 = createRun({
            testRunId: 'run-1',
            scenes: [createScene({ name: 'test A', source: { path: 'spec/a.spec.ts', line: 10 }, video: 'test-runs/run-1/video-1.webm' })],
        });
        const run2 = createRun({
            testRunId: 'run-2',
            scenes: [createScene({ name: 'test A', source: { path: 'spec/a.spec.ts', line: 10 }, video: 'test-runs/run-2/video-2.webm' })],
        });

        const history = buildExecutionHistory(scene, [run1, run2]);

        expect(history.map(entry => entry.video)).toEqual([
            'test-runs/run-1/video-1.webm',
            'test-runs/run-2/video-2.webm',
        ]);
    });

    test('omits the video of a run that did not record one', () => {
        const scene = createScene({ name: 'test A', source: { path: 'spec/a.spec.ts', line: 10 } });

        const run = createRun({
            testRunId: 'run-1',
            scenes: [createScene({ name: 'test A', source: { path: 'spec/a.spec.ts', line: 10 } })],
        });

        const history = buildExecutionHistory(scene, [run]);

        expect(history[0]).not.toHaveProperty('video');
    });

    test('includes when the scenario started in each run', () => {
        const scene = createScene({ name: 'test A', source: { path: 'spec/a.spec.ts', line: 10 } });

        const run1 = createRun({
            testRunId: 'run-1',
            startedAt: '2024-06-14T10:00:00.000Z',
            scenes: [createScene({ name: 'test A', source: { path: 'spec/a.spec.ts', line: 10 }, startedAt: '2024-06-14T10:00:05.000Z' })],
        });

        const history = buildExecutionHistory(scene, [run1]);

        expect(history[0].startedAt).toBe('2024-06-14T10:00:05.000Z');
    });

    test('includes the examples of a scenario outline recorded in each run', () => {
        const scene = createScene({ name: 'outline', source: { path: 'features/a.feature', line: 3 } });

        const run1 = createRun({
            testRunId: 'run-1',
            scenes: [createScene({
                name: 'outline',
                source: { path: 'features/a.feature', line: 3 },
                outcome: { code: ExecutionFailedWithAssertionError.Code },
                activities: [],
                scenarioOutline: {
                    template: 'When she logs in using "<username>"',
                    parameters: [{
                        name: 'Examples',
                        values: { username: 'foobar' },
                        outcome: { code: ExecutionFailedWithAssertionError.Code },
                        duration: 100,
                        activities: [{
                            type: 'Task',
                            name: 'she logs in using "foobar"',
                            outcome: { code: ExecutionFailedWithAssertionError.Code },
                            duration: 100,
                            children: [],
                            artifacts: [{ path: 'test-runs/run-1/photo.png', type: 'screenshot' }],
                        }],
                    }],
                },
            } as Partial<SceneRecord> & { name: string; source: { path: string; line: number } })],
        });

        const history = buildExecutionHistory(scene, [run1]);

        expect(history[0].scenarioOutline).toEqual({
            template: 'When she logs in using "<username>"',
            parameters: [{
                name: 'Examples',
                values: { username: 'foobar' },
                outcome: 'FAILURE',
                duration: 100,
                activities: [{
                    type: 'Task',
                    name: 'she logs in using "foobar"',
                    outcome: 'FAILURE',
                    duration: 100,
                    children: [],
                    artifacts: [{ path: 'test-runs/run-1/photo.png', type: 'screenshot' }],
                }],
            }],
        });
    });
});

test.describe('the start time of a scenario outline saved by an earlier version', () => {

    // Before #3669, a merged outline took its start time from its last example,
    // so it started after the steps of every earlier example.
    function outlineSavedWithItsLastExamplesStartTime(): SceneRecord {
        const example = (username: string, stepStartedAt: string) => ({
            name: 'Examples',
            values: { username },
            outcome: { code: ExecutionSuccessful.Code },
            duration: 1000,
            activities: [{
                type: 'Task',
                name: `she logs in using "${ username }"`,
                outcome: { code: ExecutionSuccessful.Code },
                duration: 1000,
                startedAt: stepStartedAt,
                children: [],
            }],
        });

        return createScene({
            name: 'outline',
            source: { path: 'features/a.feature', line: 3 },
            startedAt: '2024-06-14T10:00:02.000Z',
            activities: [],
            scenarioOutline: {
                template: 'When she logs in using "<username>"',
                parameters: [
                    example('tomsmith', '2024-06-14T10:00:00.100Z'),
                    example('foobar', '2024-06-14T10:00:02.100Z'),
                ],
            },
        } as Partial<SceneRecord> & { name: string; source: { path: string; line: number } });
    }

    test('is no later than its first step, in the execution history', () => {
        const scene = outlineSavedWithItsLastExamplesStartTime();

        const history = buildExecutionHistory(scene, [ createRun({ scenes: [ scene ] }) ]);

        expect(history[0].startedAt).toBe('2024-06-14T10:00:00.100Z');
    });

    test('is no later than its first step, in the latest run', () => {
        const scene = outlineSavedWithItsLastExamplesStartTime();

        const scenario = enrichSingleScenario(scene, []);

        expect(scenario.startedAt).toBe('2024-06-14T10:00:00.100Z');
    });

    test('is kept when it is already earlier than its first step', () => {
        const scene = { ...outlineSavedWithItsLastExamplesStartTime(), startedAt: '2024-06-14T10:00:00.000Z' } as SceneRecord;

        const scenario = enrichSingleScenario(scene, []);

        expect(scenario.startedAt).toBe('2024-06-14T10:00:00.000Z');
    });
});

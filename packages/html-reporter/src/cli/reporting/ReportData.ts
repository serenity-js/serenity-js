/**
 * Current schema version of the ReportData model.
 * Increment when making structural changes to the data.js format.
 *
 * @internal
 */
export const CURRENT_REPORT_DATA_SCHEMA_VERSION = 1;

/**
 * Shape of the aggregated report data embedded in data.js as
 * `window.__SERENITY_REPORT_DATA__`.
 *
 * Used by both the report template at runtime and by test factories
 * to keep mocks in sync with the real data structure.
 *
 * @internal
 */
export interface ReportData {
    schemaVersion: number;
    summary: ReportSummary;
    scenarios: ReportScenario[];
    history: ReportHistoryEntry[];
    tags: ReportTag[];
    inconsistentTests: ReportInconsistentTest[];
    newFailures: ReportScenarioRef[];
    newPasses: ReportScenarioRef[];
    systemContext?: ReportSystemContext;
    capabilities?: ReportCapabilityNode;
    specDirectory?: string;
}

/**
 * @internal
 */
export interface ReportSummary {
    title: string;
    totalScenarios: number;
    outcomes: ReportOutcomes;
    duration: number;
    startedAt: string;
    finishedAt: string;
    testRunner: string;
}

/**
 * @internal
 */
export interface ReportOutcomes {
    passed: number;
    failed: number;
    pending: number;
    skipped: number;
    compromised: number;
    error: number;
}

/**
 * @internal
 */
export interface ReportScenario {
    id?: string;
    name: string;
    category: string;
    outcome: string;
    duration: number;
    startedAt: string;
    source: ReportSource;
    tags: ReportScenarioTag[];
    activities: ReportActivity[];
    executionHistory: ReportExecutionHistoryEntry[];
    error?: ReportError;
    narrative?: string;
    description?: string;
    scenarioOutline?: ReportScenarioOutline;
    retries?: number;
    attempts?: ReportAttempt[];
    cast?: Array<{ name: string; abilities: Array<{ name: string; details?: string }> }>;
    video?: string;
}

/**
 * @internal
 */
export interface ReportSource {
    path: string;
    line?: number;
}

/**
 * @internal
 */
export interface ReportScenarioTag {
    type: string;
    name: string;
}

/**
 * @internal
 */
export interface ReportActivity {
    type?: string;
    name: string;
    outcome: string;
    duration?: number;
    startedAt?: string;
    children: ReportActivity[];
    location?: { path: string; line: number; column: number };
    error?: ReportError;
    artifacts?: Array<{ path: string; type: string; activityId?: string }>;
    restQuery?: ReportRestQuery;
    reportData?: ReportDataEntry[];
    dataTable?: string[][];
    docString?: string;
}

/**
 * @internal
 */
export interface ReportRestQuery {
    method: string;
    url: string;
    requestHeaders: string;
    requestBody?: string;
    statusCode: number;
    responseHeaders: string;
    responseBody?: string;
}

/**
 * @internal
 */
export interface ReportDataEntry {
    title: string;
    contents: string;
    contentType?: string;
}

/**
 * @internal
 */
export interface ReportExecutionHistoryEntry {
    outcome: string;
    run: string;
    timestamp?: string;
    /** When the scenario started in this run, as opposed to `timestamp`, when the run started */
    startedAt?: string;
    duration?: number;
    activities?: ReportActivity[];
    scenarioOutline?: ReportScenarioOutline;
    error?: ReportError;
    retries?: number;
    attempts?: ReportAttempt[];
    retriedAndPassed?: boolean;
    video?: string;
}

/**
 * @internal
 */
export interface ReportError {
    name: string;
    message: string;
    stack?: string;
}

/**
 * @internal
 */
export interface ReportAttempt {
    attemptNumber: number;
    outcome: string;
    duration: number;
    activities: ReportActivity[];
    error?: ReportError;
    video?: string;
}

/**
 * @internal
 */
export interface ReportScenarioOutline {
    template: string;
    parameters: ReportParameterSet[];
}

/**
 * @internal
 */
export interface ReportParameterSet {
    name?: string;
    description?: string;
    outcome: string;
    duration?: number;
    activities: ReportActivity[];
    values: Record<string, string>;
}

/**
 * @internal
 */
export interface ReportHistoryEntry {
    timestamp: string;
    duration: number;
    outcomes: ReportOutcomes;
    label: string;
    slowest: number;
    fastest: number;
    average: number;
    commit?: string;
    branch?: string;
    ciJobUrl?: string;
    repositoryUrl?: string;
    score?: ReportHistoryScore;
    modules?: Array<{
        moduleId: string;
        startedAt: string;
        finishedAt?: string;
        outcome?: 'passed' | 'failed' | 'incomplete';
        outcomes?: ReportOutcomes;
    }>;
}

/**
 * @internal
 */
export interface ReportHistoryScore {
    confidence: number;   // 0–100
    passRate: number;     // 0–100
    consistency: number;    // 0–100
    completeness: number; // 0–100
}

/**
 * @internal
 */
export interface ReportTag {
    type: string;
    name: string;
    scenarioCount: number;
    passed: number;
    failed: number;
    skipped: number;
}

/**
 * @internal
 */
export interface ReportInconsistentTest {
    name: string;
    category: string;
    source: ReportSource;
    tags: ReportScenarioTag[];
    inconsistencyRate: number;
    history: string[];
    labels: string[];
}

/**
 * @internal
 */
export interface ReportScenarioRef {
    name: string;
    category: string;
    source: ReportSource;
    tags?: ReportScenarioTag[];
}

/**
 * @internal
 */
export interface ReportSystemContext {
    nodeVersion: string;
    os: { name: string; version: string; arch: string };
    serenityVersion: string;
    testRunner: { name: string; version: string };
    browsers: Array<{ name: string; version: string }>;
    ci?: ReportCIContext;
    projectName?: string;
    packageManager?: string;
    environmentUnderTest?: string;
}

/**
 * @internal
 */
export interface ReportCIContext {
    provider: string;
    buildNumber: string;
    branch: string;
    commit: string;
    commitMessage?: string;
    commitAuthor?: string;
    jobUrl?: string;
    workflow?: string;
    repositoryUrl?: string;
    baseBranch?: string;
    pullRequestNumber?: string;
    pullRequestUrl?: string;
    triggeredBy?: string;
}

/**
 * @internal
 */
export interface ReportCapabilityNode {
    type: 'directory' | 'file';
    name: string;
    displayName?: string;
    outcomes: ReportOutcomes;
    scenarioCount?: number;
    children?: ReportCapabilityNode[];
    readme?: string;
    narrative?: string;
    scenarios?: Array<{ name: string; outcome: string; executionHistory?: string[] }>;
    score?: CapabilityScore;
    delta?: number;
}

/**
 * @internal
 */
export interface CapabilityScore {
    confidence: number;   // 0–100 composite
    passRate: number;     // 0–100
    completeness: number; // 0–100
    consistency: number;    // 0–100
}

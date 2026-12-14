// What a shell call that runs the project's tests printed of their results, as evidence that they ran: a test call
// whose tests made no request of the local API server, but printed results, ran tests that don't call it, which is the
// agent's choice, rather than its environment's doing.

/**
 * The lines, cleaned, that mocha and Serenity/JS print of tests that ran: mocha's counts, as its reporters end with,
 * such as "2 passing (44ms)", its mark of a test that passed, Serenity/JS's outcome of a scenario or an activity, such
 * as "✓ Execution successful (554ms)", and the line of its execution summary for each category, such as
 * "Calculation jobs: 1 failed, 1 total (27ms)". Mocha's "0 passing", after a --grep that matched nothing, counts too:
 * the runner ran, though no test did, as the agent chose
 */
const TEST_RESULTS: readonly RegExp[] = [
    /^\d+ (?:passing|failing|pending)\b/,
    /^[✓✔✗☕⇢] ?\S.*\(\d[^)]*\)$/,
    /^✔ \S/,
    /: +(?:\d+ [a-z]+, )+\d+ total \(\d[^)]*\)$/,
];

/** Whether a test call's `output`, its lines cleaned, shows its tests ran: some of mocha's or Serenity/JS's results */
export function showsTestResults(output: readonly string[]): boolean {
    return output.some(line => TEST_RESULTS.some(pattern => pattern.test(line)));
}

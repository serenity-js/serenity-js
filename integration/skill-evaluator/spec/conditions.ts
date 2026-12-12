// What a results directory's runs evaluated, as conditions.json has it, for the specs of the results format.
import type { Conditions } from '../src/results/schemas.ts';

const SHA = `sha256:${ 'a'.repeat(64) }`;

/** What a results directory's runs evaluated, with the template's commit and the local API server's port given */
export function conditionsOf({ templateCommit, port }: { templateCommit: string, port: number }): Conditions {
    return {
        packages: { commit: '9'.repeat(40), tarballs: {} },
        skills: { shipped: true, hash: SHA },
        specs: { commit: null, cases: {} },
        templates: { 'https://github.com/serenity-js/serenity-js-mocha-template': templateCommit },
        lockfiles: {},
        apiServer: { port },
        agents: {},
        verdict: { minPairs: 10, minLoadingPercent: 80, conventionsAllowancePoints: 5 },
    };
}

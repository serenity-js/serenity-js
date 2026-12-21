// The credentials the evaluator passes to an agent, which are the only ones a run has, are known when the run starts, so
// what a run saves has each of them replaced by value, wherever it appears, and before anything cuts the text short.

/** What takes the place of a credential */
const REDACTED = '[redacted]';

/** `text` with each of the `credentials`, as it's written and as JSON would write it, replaced by `[redacted]`; an empty one is not */
export function redact(text: string, credentials: readonly string[]): string {
    const spellings = credentials.filter(credential => credential !== '').flatMap(credential => [ credential, JSON.stringify(credential).slice(1, -1) ]);
    // the longer first, so that a credential that's part of another doesn't leave the rest of it behind
    return [ ...new Set(spellings) ].sort((one, other) => other.length - one.length)
        .reduce((redacted, spelling) => redacted.replaceAll(spelling, REDACTED), text);
}

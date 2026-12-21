// Text that may quote a credential, as a finding or a refusal keeps it: what looks like a token is replaced, before
// anything cuts the text short, so that a cut can't leave a token without the characters that make it recognisable.

/**
 * What looks like a token, which a line that quotes a rejected credential may carry along: a bearer or basic one, one of
 * GitHub's, however it's named in the line, or the user and password of a URL
 */
const TOKENS = /\b[Bb]earer\s+[\w.~+/=-]+|\b[Bb]asic\s+(?=[\w+/-]*(?:[a-z][A-Z]|[\d+/=]))[\w+/-]{8,}={0,2}|(?:gh[pousr]_|github_pat_)\w+|(?<=:\/\/)[^/\s:@]+:[^/\s]+(?=@[^@\s/]*(?:[/\s]|$))/g;

/** `text` without what looks like a token, which `[redacted]` takes the place of, after the word "Bearer" or "Basic" where one names it */
export function redact(text: string): string {
    return text.replaceAll(TOKENS, match => (/^(?:bearer|basic)\s/i.test(match) ? `${ match.split(/\s/)[0] } [redacted]` : '[redacted]'));
}

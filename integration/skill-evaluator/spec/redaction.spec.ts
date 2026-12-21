import { describe, expect, it } from 'vitest';

import { redact } from '../src/redaction.ts';

describe('redact', () => {

    it('replaces each credential with [redacted], wherever it appears', () => {
        expect(redact('key=kiro-key-1234 and again kiro-key-1234, with token ghp_madeup5678', [ 'kiro-key-1234', 'ghp_madeup5678' ]))
            .toBe('key=[redacted] and again [redacted], with token [redacted]');
    });

    it('replaces a credential that is written as JSON would write it', () => {
        const credential = 'made"up\\key';

        expect(redact(JSON.stringify({ command: `curl -H ${ credential }` }), [ credential ])).toBe('{"command":"curl -H [redacted]"}');
    });

    it('redacts the longer credential whole when another is part of it', () => {
        expect(redact('token-abc-123', [ 'token-abc', 'token-abc-123' ])).toBe('[redacted]');
    });

    it('redacts nothing for an empty credential', () => {
        expect(redact('nothing to see here', [ '' ])).toBe('nothing to see here');
        expect(redact('nothing to see here', [])).toBe('nothing to see here');
    });

    it('leaves text without a credential unchanged, though it looks like a token', () => {
        const text = 'Authorization: Bearer abc.def-123 for ghp_looksliketoken and https://user:secret@host/x';

        expect(redact(text, [ 'kiro-key-1234' ])).toBe(text);
    });
});

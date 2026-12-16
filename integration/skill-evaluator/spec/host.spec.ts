import { describe, expect, it } from 'vitest';

import { isOwnHost } from '../server/host.ts';

describe('the Host of a request to the local API server', () => {

    it.each([
        [ '127.0.0.1:4170' ],
        [ 'localhost:4170' ],
        [ 'LOCALHOST:4170' ],
    ])('accepts %s, when the server listens on 4170', host => {
        expect(isOwnHost(host, 4170)).toBe(true);
    });

    it.each([
        [ 'a web page\'s name for 127.0.0.1', 'attacker.example.com:4170' ],
        [ 'a name that merely starts with localhost', 'localhost.attacker.example.com:4170' ],
        [ 'a name that merely ends with 127.0.0.1', 'attacker-127.0.0.1:4170' ],
        [ 'another port of 127.0.0.1', '127.0.0.1:4171' ],
        [ 'another port of localhost', 'localhost:80' ],
        [ 'no port', '127.0.0.1' ],
        [ 'IPv6 loopback', '[::1]:4170' ],
        [ 'an empty host', '' ],
        [ 'no host', undefined ],
    ])('refuses %s', (_what, host) => {
        expect(isOwnHost(host, 4170)).toBe(false);
    });
});

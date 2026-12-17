import { EventEmitter } from 'node:events';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Daemon } from '../src/child-processes.ts';

const started: Array<{ command: string, args: string[], env?: NodeJS.ProcessEnv }> = [];
// the daemons the mock started, which exit when a spec says so
const exits: Array<(code: number | null, printed: string) => void> = [];

vi.mock('../src/child-processes.ts', () => ({
    startDaemon: (command: string, args: string[], env?: NodeJS.ProcessEnv): Daemon => {
        started.push({ command, args, env });
        const output = new EventEmitter();
        let printed = '';
        let exit: (code: number | null) => void;
        const exited = new Promise<number | null>(resolve => exit = resolve);
        exits.push((code, text) => {
            printed += text;
            exit(code);
        });
        queueMicrotask(() => output.emit('chunk', 'listening on 4170\n', 'stdout'));
        return {
            pid: 4242,
            output: () => printed,
            onOutput: listener => { output.on('chunk', listener); },
            exited,
            stop: () => {
                exit(null);
                return exited.then(() => undefined);
            },
        };
    },
}));

const { apiServerEnvironment, startApiServer } = await import('../src/api-server.ts');

describe('the process of the local API server', () => {

    const host = {
        PATH: '/usr/bin:/bin',
        HOME: '/Users/someone',
        USER: 'someone',
        KIRO_API_KEY: 'kiro-secret',
        COPILOT_GITHUB_TOKEN: 'copilot-secret',
        GH_TOKEN: 'github-secret',
        GITHUB_TOKEN: 'github-secret',
        AWS_SECRET_ACCESS_KEY: 'aws-secret',
        HTTPS_PROXY: 'http://user:password@proxy:3128',
        NODE_OPTIONS: '--require /tmp/preload.js',
    };

    beforeEach(() => {
        started.length = 0;
        exits.length = 0;
    });

    it('is the PATH and HOME of the host, and nothing else', () => {
        expect(apiServerEnvironment(host)).toEqual({ PATH: '/usr/bin:/bin', HOME: '/Users/someone' });
    });

    it('leaves out a variable the host does not have', () => {
        expect(apiServerEnvironment({ PATH: '/usr/bin' })).toEqual({ PATH: '/usr/bin' });
    });

    it('is all the server gets, so no credential of an agent reaches it', async () => {
        const original = { ...process.env };
        Object.assign(process.env, host);
        try {
            await startApiServer({ port: 4170, log: '/tmp/skill-evaluator-api-server-environment/requests.jsonl' });
        }
        finally {
            for (const name of Object.keys(host)) {
                if (original[name] === undefined) {
                    delete process.env[name];
                }
                else {
                    process.env[name] = original[name];
                }
            }
        }

        expect(started).toHaveLength(1);
        expect(started[0].env).toEqual({ PATH: host.PATH, HOME: host.HOME });
        expect(JSON.stringify(started[0].env)).not.toMatch(/secret|password/);
    });

    describe('when it stops', () => {

        const start = () => startApiServer({ port: 4170, log: '/tmp/skill-evaluator-api-server-process/requests.jsonl' });

        it('is running until it exits', async () => {
            const server = await start();

            expect(server.stopped()).toBeUndefined();
        });

        it('says how it exited, and the last line it printed, when it exits though the harness has not stopped it', async () => {
            const server = await start();

            exits[0](134, 'listening on 4170\nFATAL ERROR: Reached heap limit\n');
            await new Promise(resolve => setImmediate(resolve));

            expect(server.stopped()).toBe('exited with 134: FATAL ERROR: Reached heap limit');
        });

        it('is not stopped by an exit the harness asked for', async () => {
            const server = await start();

            await server.stop();
            await new Promise(resolve => setImmediate(resolve));

            expect(server.stopped()).toBeUndefined();
        });
    });
});

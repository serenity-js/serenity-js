import { EventEmitter } from 'node:events';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Daemon } from '../src/child-processes.ts';

const started: Array<{ command: string, args: string[], env?: NodeJS.ProcessEnv }> = [];

vi.mock('../src/child-processes.ts', () => ({
    startDaemon: (command: string, args: string[], env?: NodeJS.ProcessEnv): Daemon => {
        started.push({ command, args, env });
        const output = new EventEmitter();
        queueMicrotask(() => output.emit('chunk', 'listening on 4170\n', 'stdout'));
        return {
            output: () => '',
            onOutput: listener => { output.on('chunk', listener); },
            exited: new Promise(() => undefined),
            stop: () => Promise.resolve(),
        };
    },
}));

const { apiServerEnvironment, startApiServer } = await import('../src/api-server.ts');

describe('the environment of the local API server', () => {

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
});

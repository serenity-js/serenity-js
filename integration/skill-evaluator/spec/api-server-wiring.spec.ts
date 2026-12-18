import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeDaemons } from './fake-daemon.ts';

// startApiServer and withApiServer are the real local API server: ApiServers with the real startDaemon, and the host's
// environment. Here startDaemon is a double, to see what they hand it, so no process starts.
const doubles = fakeDaemons();
vi.mock('../src/child-processes.ts', () => ({ startDaemon: (...args: Parameters<typeof doubles.startDaemon>) => doubles.startDaemon(...args) }));

const { startApiServer, withApiServer } = await import('../src/api-server.ts');

describe('the real local API server', () => {

    const credentials = { KIRO_API_KEY: 'kiro-secret', COPILOT_GITHUB_TOKEN: 'copilot-secret', GH_TOKEN: 'github-secret', AWS_SECRET_ACCESS_KEY: 'aws-secret', NODE_OPTIONS: '--require /tmp/preload.js' };
    let before: NodeJS.ProcessEnv;

    beforeEach(() => {
        doubles.started.length = 0;
        before = { ...process.env };
        Object.assign(process.env, credentials, { PATH: '/usr/bin:/bin', HOME: '/Users/someone' });
    });
    afterEach(() => {
        for (const name of Object.keys(process.env)) {
            delete process.env[name];
        }
        Object.assign(process.env, before);
    });

    it("starts with the PATH and HOME of the harness's own environment, and none of its credentials", async () => {
        await startApiServer({ port: 4170, log: '/tmp/skill-evaluator-api-server-wiring/requests.jsonl' });
        await withApiServer('/tmp/skill-evaluator-api-server-wiring/with.jsonl', 4170, async () => undefined);

        expect(doubles.started.map(({ env }) => env)).toEqual([ { PATH: '/usr/bin:/bin', HOME: '/Users/someone' }, { PATH: '/usr/bin:/bin', HOME: '/Users/someone' } ]);
        expect(doubles.started.map(({ command }) => command)).toEqual([ process.execPath, process.execPath ]);
    });
});

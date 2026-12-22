import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { apiServerEnvironment, ApiServers } from '../src/api-server.ts';
import { fakeDaemons } from './fake-daemon.ts';

// The logic that starts the local API server, waits until it listens, reads what it logged, notices it exit, and stops
// it, with the daemon it starts a double, so it needs no port: api-server.spec.ts has the real server.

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

    let directory: string;
    let log: string;

    beforeEach(() => {
        directory = mkdtempSync(join(tmpdir(), 'skill-evaluator-api-server-process-'));
        log = join(directory, 'run', 'requests.jsonl');
    });
    afterEach(() => rmSync(directory, { recursive: true, force: true }));

    it('is the PATH and HOME of the host, and nothing else', () => {
        expect(apiServerEnvironment(host)).toEqual({ PATH: '/usr/bin:/bin', HOME: '/Users/someone' });
    });

    it('leaves out a variable the host does not have', () => {
        expect(apiServerEnvironment({ PATH: '/usr/bin' })).toEqual({ PATH: '/usr/bin' });
    });

    it('starts server.ts, on the port and with the log it is given, and resolves once the server says it listens on that port', async () => {
        const { startDaemon, started } = fakeDaemons({ ready: false });
        const pending = new ApiServers({ startDaemon, host }).start({ port: 4170, log });
        let resolved = false;
        void pending.then(() => resolved = true);

        started[0].daemon.print('listening on 4171\n');
        await new Promise(resolve => setImmediate(resolve));
        expect(resolved, 'a server listening on another port').toBe(false);

        started[0].daemon.print('listening on 4170\n');
        const server = await pending;

        expect(started[0].args.slice(-4)).toEqual([ '--port', '4170', '--log', log ]);
        expect(started[0].args[0]).toMatch(/server[/\\]server\.ts$/);
        expect(server.urls.mathjs).toBe('http://127.0.0.1:4170/v4/');
    });

    it('waits for the line that names its own port, not one that only starts with it, and for the whole line', async () => {
        const { startDaemon, started } = fakeDaemons({ ready: false });
        const pending = new ApiServers({ startDaemon, host }).start({ port: 4170, log });
        let resolved = false;
        void pending.then(() => resolved = true);
        const settle = () => new Promise(resolve => setImmediate(resolve));

        started[0].daemon.print('listening on 41700\n');
        await settle();
        expect(resolved, 'listening on 41700').toBe(false);

        started[0].daemon.print('listening on 417');
        await settle();
        expect(resolved, 'a line that has not ended').toBe(false);

        started[0].daemon.print('0\n');
        await settle();
        expect(resolved, 'listening on 4170, in two chunks').toBe(true);
    });

    it('does not take a line on its stderr for the server saying it listens', async () => {
        const { startDaemon, started } = fakeDaemons({ ready: false });
        const pending = new ApiServers({ startDaemon, host }).start({ port: 4170, log });
        let resolved = false;
        void pending.then(() => resolved = true);

        started[0].daemon.print('listening on 4170\n', 'stderr');
        await new Promise(resolve => setImmediate(resolve));

        expect(resolved).toBe(false);
    });

    it('refuses to start when the server exits first, saying what it printed, and which port is in use when it says EADDRINUSE', async () => {
        const crashing = fakeDaemons({ ready: false });
        const crashed = new ApiServers({ startDaemon: crashing.startDaemon, host }).start({ port: 4170, log });
        crashing.started[0].daemon.print('Error: boom\n', 'stderr');
        crashing.started[0].daemon.exitsWith(1);

        await expect(crashed).rejects.toThrow("the local API server didn't start on port 4170: it exited with 1: Error: boom");

        const busy = fakeDaemons({ ready: false });
        const taken = new ApiServers({ startDaemon: busy.startDaemon, host }).start({ port: 4170, log });
        busy.started[0].daemon.print('Error: listen EADDRINUSE: address already in use 127.0.0.1:4170\n', 'stderr');
        busy.started[0].daemon.exitsWith(1);

        await expect(taken).rejects.toThrow('port 4170, which config.json sets for the local API server, is in use');
    });

    describe('answering wrongly', () => {

        const wrongAnswers = () => join(directory, 'run', 'wrong-answers.json');
        const start = () => {
            const doubles = fakeDaemons();
            return new ApiServers({ startDaemon: doubles.startDaemon, host }).start({ port: 4170, log }).then(server => ({ server, args: doubles.started[0].args }));
        };

        it('starts the server with a file of its own to read the wrong answers from, next to its log', async () => {
            const { args } = await start();

            expect(args.slice(1, 3)).toEqual([ '--wrong-answers', wrongAnswers() ]);
        });

        it('starts with none, even when an earlier evaluation that stopped left some', async () => {
            mkdirSync(join(directory, 'run'), { recursive: true });
            writeFileSync(wrongAnswers(), JSON.stringify([ { api: 'mathjs', result: '4', answer: '5' } ]));

            await start();

            expect(existsSync(wrongAnswers())).toBe(false);
        });

        it('writes the wrong answers the server is to give, until it is told to answer rightly again', async () => {
            const { server } = await start();
            const answers = [ { api: 'mathjs', result: '12.7 cm', answer: '12.8 cm' } as const ];

            server.answerWrongly(answers);
            expect(JSON.parse(readFileSync(wrongAnswers(), 'utf8'))).toEqual(answers);

            server.answerRightly();
            expect(existsSync(wrongAnswers())).toBe(false);
        });

        it('has no wrong answers to clear when none were set', async () => {
            const { server } = await start();

            expect(() => server.answerRightly()).not.toThrow();
        });

        it('answers wrongly while it runs what it is given, and rightly once that is done, even when it throws', async () => {
            const { server } = await start();
            const answers = [ { api: 'frankfurter', base: 'EUR', symbol: 'USD', answer: -1 } as const ];

            await expect(server.answeringWrongly(answers, () => {
                expect(existsSync(wrongAnswers())).toBe(true);
                throw new Error('the checks failed');
            })).rejects.toThrow('the checks failed');

            expect(existsSync(wrongAnswers())).toBe(false);
        });
    });

    describe('when it stops', () => {

        const start = () => {
            const doubles = fakeDaemons();
            return new ApiServers({ startDaemon: doubles.startDaemon, host }).start({ port: 4170, log }).then(server => ({ server, daemon: doubles.started[0].daemon }));
        };

        it('is running until it exits', async () => {
            const { server } = await start();

            expect(server.stopped()).toBeUndefined();
        });

        it('says how it exited, and the last line it printed, when it exits though the harness has not stopped it', async () => {
            const { server, daemon } = await start();

            daemon.print('FATAL ERROR: Reached heap limit\n');
            daemon.exitsWith(134);
            await new Promise(resolve => setImmediate(resolve));

            expect(server.stopped()).toBe('exited with 134: FATAL ERROR: Reached heap limit');
        });

        it('says it was killed, which has no exit code, as run reads it', async () => {
            const { server, daemon } = await start();

            daemon.exitsWith(null);
            await new Promise(resolve => setImmediate(resolve));

            expect(server.stopped()).toBe('exited with null: listening on 4170');
        });

        it('is not stopped by an exit the harness asked for', async () => {
            const { server } = await start();

            await server.stop();
            await new Promise(resolve => setImmediate(resolve));

            expect(server.stopped()).toBeUndefined();
        });
    });

    describe('withApiServer', () => {

        const servers = (doubles = fakeDaemons()) => ({ doubles, servers: new ApiServers({ startDaemon: doubles.startDaemon, host }) });

        it('keeps the server running while the run uses it, serves the run its URLs, and stops it afterwards', async () => {
            const { doubles, servers: apiServers } = servers();
            let during: { running: boolean, urls: string, stopped: string | undefined } | undefined;

            const result = await apiServers.with(log, 4170, async server => {
                const daemon = doubles.started[0].daemon;
                during = { running: daemon.running, urls: server.urls.mathjs, stopped: server.stopped() };
                return 'the run';
            });

            expect(result).toBe('the run');
            expect(during).toEqual({ running: true, urls: 'http://127.0.0.1:4170/v4/', stopped: undefined });
            expect(doubles.started[0].daemon.running).toBe(false);
        });

        it("stops the server when the run fails too, and fails with the run's error", async () => {
            const { doubles, servers: apiServers } = servers();

            await expect(apiServers.with(log, 4170, async () => {
                throw new Error('the run failed');
            })).rejects.toThrow(/the run failed/);

            expect(doubles.started[0].daemon.running).toBe(false);
        });

        it("starts with an empty log, so a resumed run doesn't count the requests of the attempt before it", async () => {
            const { servers: apiServers } = servers();
            writeFileSync(join(directory, 'earlier.jsonl'), '{"at":"2026-11-13T00:00:00.000Z","method":"GET","path":"/v4/?expr=1"}\n');

            expect(await apiServers.with(join(directory, 'earlier.jsonl'), 4170, async server => server.requests())).toEqual([]);
        });

        it('reads the requests the server logged, from its log, as the run goes on', async () => {
            const { servers: apiServers } = servers();

            const requests = await apiServers.with(log, 4170, async server => {
                writeFileSync(log, `${ JSON.stringify({ at: '2026-11-13T00:00:00.000Z', method: 'GET', path: '/v4/?expr=1', probe: false }) }\n`);
                return server.requests();
            });

            expect(requests).toEqual([ { at: '2026-11-13T00:00:00.000Z', method: 'GET', path: '/v4/?expr=1', probe: false } ]);
            expect(readFileSync(log, 'utf8')).toContain('/v4/?expr=1');
        });
    });
});

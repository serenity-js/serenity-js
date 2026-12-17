import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { type IncomingHttpHeaders, request as httpRequest } from 'node:http';
import { Agent } from 'node:http';
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { type ApiServer, ensurePortFree, freePort, serverRequestsOf, startApiServer, withApiServer } from '../src/api-server.ts';
import { describeNeedingAPort } from './needs-a-port.ts';

/** A request to the local server, with an agent of its own, so a proxy the environment names doesn't get in the way. */
// `body` is sent as JSON, with its content type; `raw`, as it is, with `type`; `host` replaces the Host header
function callWithHeaders(url: string, { method = 'GET', body, raw, type, host }: { method?: string, body?: unknown, raw?: string, type?: string, host?: string } = {}): Promise<{ status: number, type: string, body: string, headers: IncomingHttpHeaders }> {
    const sent = raw ?? (body === undefined ? undefined : JSON.stringify(body));
    const contentType = type ?? (body === undefined ? undefined : 'application/json');
    return new Promise((resolve, reject) => {
        const request = httpRequest(url, { method, agent: new Agent(), headers: { ...contentType ? { 'content-type': contentType } : {}, ...host === undefined ? {} : { host } } }, response => {
            let text = '';
            response.on('data', chunk => text += chunk).on('end', () => resolve({ status: response.statusCode!, type: String(response.headers['content-type']), body: text, headers: response.headers }));
        });
        request.on('error', reject);
        request.end(sent);
    });
}

async function call(url: string, options: Parameters<typeof callWithHeaders>[1] = {}): Promise<{ status: number, type: string, body: string }> {
    const { status, type, body } = await callWithHeaders(url, options);
    return { status, type, body };
}

describeNeedingAPort(() => {
    describe('the local API server over HTTP', () => {

        let directory: string;
        let server: ApiServer;

        beforeAll(async () => {
            directory = mkdtempSync(join(tmpdir(), 'skill-evaluator-server-'));
            server = await startApiServer({ port: await freePort(), log: join(directory, 'requests.jsonl') });
        });
        afterAll(async () => {
            await server.stop();
            rmSync(directory, { recursive: true, force: true });
        });

        it('listens on 127.0.0.1 on the port the harness picked, and answers a request there, as text/html, and logs it', async () => {
            const response = await call(`${ server.urls.mathjs }?expr=${ encodeURIComponent('2 + 2') }`);

            expect(response).toEqual({ status: 200, type: 'text/html; charset=utf-8', body: '4' });
            expect(server.requests().at(-1)).toMatchObject({ method: 'GET', path: '/v4/?expr=2%20%2B%202', probe: false });
        });

        it('refuses a request whose Host is not its own, with status 403, and does not log it', async () => {
            const logged = server.requests().length;

            const response = await call(`${ server.urls.mathjs }?expr=2%2B2`, { host: `attacker.example.com:${ server.port }` });

            expect(response.status).toBe(403);
            expect(response.body).toContain('Forbidden');
            expect(server.requests()).toHaveLength(logged);
        });
    });

    describe('freePort', () => {
        it('picks a port nothing listens on', async () => {
            expect(await freePort()).toBeGreaterThan(0);
        });
    });

    describe('a port in use', () => {

        let directory: string;
        let other: Server;
        let port: number;

        beforeEach(async () => {
            directory = mkdtempSync(join(tmpdir(), 'skill-evaluator-busy-'));
            port = await freePort();
            other = createServer();
            await new Promise<void>(resolve => other.listen(port, '127.0.0.1', resolve));
        });
        afterEach(async () => {
            await new Promise(resolve => other.close(resolve));
            rmSync(directory, { recursive: true, force: true });
        });

        it('refuses to start the local API server, and says which port is in use', async () => {
            await expect(startApiServer({ port, log: join(directory, 'server.jsonl') }))
                .rejects.toThrow(`port ${ port }, which config.json sets for the local API server, is in use: stop what listens on it, or set another apiServer.port`);
        });

        it('refuses to start the evaluation before preparing anything', async () => {
            await expect(ensurePortFree(port)).rejects.toThrow(`port ${ port }, which config.json sets for the local API server, is in use`);
            await expect(ensurePortFree(await freePort())).resolves.toBeUndefined();
        });
    });

    describe('withApiServer', () => {

        let directory: string;

        beforeEach(() => {
            directory = mkdtempSync(join(tmpdir(), 'skill-evaluator-with-server-'));
        });
        afterEach(() => rmSync(directory, { recursive: true, force: true }));

        it('keeps the server running while the run uses it, and stops it afterwards', async () => {
            let url = '';
            const status = await withApiServer(join(directory, 'run', 'server.jsonl'), await freePort(), async server => {
                url = `${ server.urls.mathjs }?expr=1`;
                return (await call(url)).status;
            });

            expect(status).toBe(200);
            await expect(call(url)).rejects.toThrow(/ECONNREFUSED/);
        });

        it('stops the server when the run fails too', async () => {
            let url = '';
            await expect(withApiServer(join(directory, 'server.jsonl'), await freePort(), async server => {
                url = `${ server.urls.mathjs }?expr=1`;
                throw new Error('the run failed');
            })).rejects.toThrow(/the run failed/);

            await expect(call(url)).rejects.toThrow(/ECONNREFUSED/);
        });

        it("starts with an empty log, so a resumed run doesn't count the requests of the attempt before it", async () => {
            const log = join(directory, 'server.jsonl');
            writeFileSync(log, '{"at":"2026-11-13T00:00:00.000Z","method":"GET","path":"/v4/?expr=1"}\n');

            expect(await withApiServer(log, await freePort(), async server => server.requests())).toEqual([]);
        });
    });
});

describe('serverRequestsOf', () => {

    const request = (probe: boolean) => ({ at: '2026-11-13T00:00:00.000Z', method: 'GET', path: '/v4/?expr=1', probe });

    it("tells the agent's requests from those of the harness's checks, which came after the agent finished", () => {
        expect(serverRequestsOf([ request(false), request(false), request(false), request(false), request(false) ], 2)).toEqual({ agent: 2, checks: 3 });
    });

    it("doesn't count the harness's probes as requests of its checks", () => {
        expect(serverRequestsOf([ request(false), request(true) ], 1)).toEqual({ agent: 1, checks: 0 });
    });
});

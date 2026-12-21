// The harness's side of the local API server: it starts server/server.ts on the port config.json sets, in a process of
// its own, which keeps answering while the harness's own checks block on tsc and npm test, and reads the requests it
// logged. One port for the whole evaluation means every run calls the same URLs.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';

import type { WrongAnswer } from '../server/wrong-answers.ts';
import { type Daemon, startDaemon } from './child-processes.ts';
import { evalRoot } from './config.ts';

export interface ApiServerUrls {
    /** The math.js API's base URL, as the template's test script gives it to the scenarios */
    mathjs: string;
    /** The Frankfurter API's base URL, for the cases whose `apis` name it */
    frankfurter: string;
}

/** `text` with `{{frankfurter}}` and `{{mathjs}}` replaced by the local API server's URLs, as in a prompt or a reference solution. */
export function fillInUrls(text: string, urls: ApiServerUrls): string {
    return text.replaceAll('{{frankfurter}}', urls.frankfurter).replaceAll('{{mathjs}}', urls.mathjs);
}

export interface ServerRequest {
    at: string;
    method: string;
    path: string;
    /** It was one of the harness's probes, rather than a request of the agent's or of npm test's */
    probe: boolean;
    /** The server answered it wrongly, as it was set to; absent when it didn't */
    wrong?: true;
}

export interface ApiServer {
    port: number;
    urls: ApiServerUrls;
    /** The requests the server answered, from its log */
    requests(): ServerRequest[];
    /** From now on, answers each request that has one of `answers` wrongly, until `answerRightly` */
    answerWrongly(answers: readonly WrongAnswer[]): void;
    /** From now on, answers every request rightly */
    answerRightly(): void;
    /** Answers wrongly, as `answerWrongly` does, while `use` runs, and rightly once it settles, whatever it does */
    answeringWrongly<T>(answers: readonly WrongAnswer[], use: () => T | Promise<T>): Promise<T>;
    /** What the server printed, such as the error it stopped with */
    output(): string;
    /** How the server exited, and what it last printed, if it did, though the harness hadn't stopped it; `undefined` while it runs */
    stopped(): string | undefined;
    stop(): Promise<void>;
}

export function urlsOf(port: number): ApiServerUrls {
    return { mathjs: `http://127.0.0.1:${ port }/v4/`, frankfurter: `http://127.0.0.1:${ port }/v1` };
}

/** A port on 127.0.0.1 that nothing listens on. */
export function freePort(): Promise<number> {
    return new Promise((resolve, reject) => {
        const probe = createServer();
        probe.on('error', reject);
        probe.listen(0, '127.0.0.1', () => {
            const { port } = probe.address() as { port: number };
            probe.close(() => resolve(port));
        });
    });
}

function portInUse(port: number): Error {
    return new Error(`port ${ port }, which config.json sets for the local API server, is in use: stop what listens on it, or set another apiServer.port`);
}

/** Refuses a port something already listens on, so the evaluation stops before it prepares anything. */
export function ensurePortFree(port: number): Promise<void> {
    return new Promise((resolve, reject) => {
        const probe = createServer();
        probe.on('error', error => reject((error as NodeJS.ErrnoException).code === 'EADDRINUSE' ? portInUse(port) : error));
        probe.listen(port, '127.0.0.1', () => probe.close(() => resolve()));
    });
}

/**
 * What the local API server gets of the host's environment: the PATH and HOME it starts with. It reads nothing else, and
 * evaluates what the agents' code sends it, so it never sees an agent's credentials, or anyone else's.
 */
export function apiServerEnvironment(host: NodeJS.ProcessEnv): Record<string, string> {
    return Object.fromEntries([ 'PATH', 'HOME' ].filter(name => host[name] !== undefined).map(name => [ name, host[name] as string ]));
}

/** What starts and stops the local API server, which a spec can stand in for */
export interface ApiServersDependencies {
    /** Starts a command that runs until it's stopped, as startDaemon in child-processes.ts does */
    startDaemon: (command: string, args: string[], env: NodeJS.ProcessEnv) => Daemon;
    /** The environment the server's own is taken from */
    host: NodeJS.ProcessEnv;
}

/** Starts the local API server, waits until it listens, notices it exit, and stops it, with the daemon it starts given. */
export class ApiServers {

    private readonly dependencies: ApiServersDependencies;

    constructor(dependencies: ApiServersDependencies) {
        this.dependencies = dependencies;
    }

    /** Starts the local API server on `port`, logging its requests to `log`, which it empties first, and resolves once it listens. */
    start({ port, log }: { port: number, log: string }): Promise<ApiServer> {
        mkdirSync(dirname(log), { recursive: true });
        writeFileSync(log, '');
        // the file the server reads its wrong answers from, which the harness writes while a check needs them; one an
        // evaluation that stopped left would make this one's answers wrong
        const wrongAnswers = join(dirname(log), 'wrong-answers.json');
        rmSync(wrongAnswers, { force: true });
        let stopping = false;
        let exit: string | undefined;
        const server = this.dependencies.startDaemon(process.execPath, [ join(evalRoot, 'server', 'server.ts'), '--wrong-answers', wrongAnswers, '--port', String(port), '--log', log ], apiServerEnvironment(this.dependencies.host));
        server.exited.then(code => {
            const last = server.output().trim().split('\n').at(-1);
            exit = stopping ? undefined : `exited with ${ code }${ last ? `: ${ last }` : '' }`;
        });
        return new Promise((resolve, reject) => {
            server.exited.then(code => reject(server.output().includes('EADDRINUSE')
                ? portInUse(port)
                : new Error(`the local API server didn't start on port ${ port }: it exited with ${ code }${ server.output() ? `: ${ server.output().trim() }` : '' }`)));
            // the server prints "listening on <port>" on its own line, on its stdout, which may arrive in pieces
            let stdout = '';
            const listening = new RegExp(`(^|\\n)listening on ${ port }\\r?\\n`);
            server.onOutput((chunk, stream) => {
                if (stream !== 'stdout') {
                    return;
                }
                stdout += chunk;
                if (listening.test(stdout)) {
                    const answerRightly = () => rmSync(wrongAnswers, { force: true });
                    resolve({
                        port,
                        urls: urlsOf(port),
                        answerWrongly: answers => writeFileSync(wrongAnswers, JSON.stringify(answers)),
                        answerRightly,
                        answeringWrongly: async (answers, use) => {
                            writeFileSync(wrongAnswers, JSON.stringify(answers));
                            try {
                                return await use();
                            }
                            finally {
                                answerRightly();
                            }
                        },
                        requests: () => readFileSync(log, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line) as ServerRequest),
                        output: () => server.output(),
                        stopped: () => exit,
                        stop: () => {
                            stopping = true;
                            return server.stop();
                        },
                    });
                }
            });
        });
    }

    /** Runs `use` with a local API server on `port`, logging to `log`, and stops the server once `use` settles. */
    async with<T>(log: string, port: number, use: (server: ApiServer) => Promise<T>): Promise<T> {
        const server = await this.start({ port, log });
        try {
            return await use(server);
        }
        finally {
            await server.stop();
        }
    }
}

// the real server: a process of its own, with the host's PATH and HOME
const servers = new ApiServers({ startDaemon, host: process.env });

/** Starts the real local API server on `port`, logging its requests to `log`, which it empties first, and resolves once it listens. */
export function startApiServer(options: { port: number, log: string }): Promise<ApiServer> {
    return servers.start(options);
}

/** Runs `use` with the real local API server on `port`, logging to `log`, and stops the server once `use` settles. */
export function withApiServer<T>(log: string, port: number, use: (server: ApiServer) => Promise<T>): Promise<T> {
    return servers.with(log, port, use);
}

import { execFileSync } from 'node:child_process';
import { createReadStream, createWriteStream, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { Writable } from 'node:stream';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { adapterOf, versionOf } from '../src/agents/index.ts';
import { spawnWithTimeout } from '../src/child-processes.ts';
import { loadConfig } from '../src/config.ts';
import { RunEnvironment } from '../src/run-environment.ts';
import { modelProblem, preflightProblems, resultOf } from '../src/runs.ts';
import { checksSandbox, checksSandboxFor, SANDBOX_EXEC, sandboxed, sandboxPathsOf, sandboxProblems, sandboxProfile } from '../src/sandbox.ts';

describe('loadConfig', () => {
    it('sets one port for the local API server, for the whole evaluation, so every run gets the same prompts and URLs', () => {
        expect(loadConfig().apiServer).toEqual({ port: 4170 });
    });

    it('pins Copilot to "auto", since the licence only includes Copilot Fusion, which has no model ID of its own', () => {
        expect(loadConfig().models.copilot).toBe('auto');
    });
});

describe("an agent's command", () => {

    it('runs Kiro headless, in its sandbox, with every tool trusted, the model pinned and the events streamed', () => {
        expect(adapterOf('kiro').command('claude-opus-5.5', 'Add a scenario.')).toEqual({
            command: 'kiro-cli',
            args: [ 'chat', '--v3', '--no-interactive', '--sandbox', '--trust-all-tools', '--output-format', 'stream-json', '--model', 'claude-opus-5.5', 'Add a scenario.' ],
        });
    });

    it('runs Copilot headless, with the model pinned, its events as JSONL, every tool allowed, its shell commands in the OS sandbox, and the local API server reachable', () => {
        expect(adapterOf('copilot').command('claude-opus-5.5', 'Add a scenario.')).toEqual({
            command: 'copilot',
            args: [
                '-p', 'Add a scenario.', '--output-format', 'json', '--model', 'claude-opus-5.5', '--no-ask-user',
                '--allow-all-tools', '--allow-url=127.0.0.1,localhost', '--sandbox', '--disable-builtin-mcps',
            ],
        });
    });
});

describe('spawnWithTimeout', () => {

    let directory: string;

    beforeEach(() => {
        directory = mkdtempSync(join(tmpdir(), 'skill-evaluator-spawn-'));
    });
    afterEach(() => rmSync(directory, { recursive: true, force: true }));

    const run = (script: string, timeoutMs: number) => spawnWithTimeout('sh', [ '-c', script ], {
        cwd: directory, env: process.env, stdout: join(directory, 'stdout'), stderr: join(directory, 'stderr'), timeoutMs,
    });

    it('reports an agent that finishes in time, with its exit code and output', async () => {
        const result = await run('echo started; exit 3', 10_000);

        expect(result).toMatchObject({ exitCode: 3, timedOut: false });
        expect(readFileSync(join(directory, 'stdout'), 'utf8')).toBe('started\n');
    });

    it("resolves only once the agent's output is in its files, however slowly they're written", async () => {
        const written: string[] = [];
        const slowly = () => new Writable({
            write(chunk: Buffer, _, done) {
                setTimeout(() => { written.push(chunk.toString()); done(); }, 200);
            },
        });

        const result = await spawnWithTimeout('sh', [ '-c', 'echo one; echo two >&2' ], {
            cwd: directory, env: process.env, stdout: join(directory, 'stdout'), stderr: join(directory, 'stderr'), timeoutMs: 10_000, openOutput: slowly,
        });

        expect(result.exitCode).toBe(0);
        expect(written.sort()).toEqual([ 'one\n', 'two\n' ]);
    });

    it('resolves after the deadline, with timedOut, though a process that left the group keeps the output open', async () => {
        // a detached sleep, in a process group of its own, inherits the output, and outlives its parent
        const script = [
            "const sleep = require('child_process').spawn('sleep', [ '60' ], { detached: true, stdio: [ 'ignore', 'inherit', 'inherit' ] })",
            "require('fs').writeFileSync('held.pid', String(sleep.pid))",
            'sleep.unref()',
            'setInterval(() => {}, 1000)',
        ].join('; ');
        const started = Date.now();
        try {
            const result = await spawnWithTimeout(process.execPath, [ '-e', script ], {
                cwd: directory, env: process.env, stdout: join(directory, 'stdout'), stderr: join(directory, 'stderr'), timeoutMs: 300, graceMs: 100,
            });

            expect(result.timedOut).toBe(true);
            expect(Date.now() - started).toBeLessThan(5_000);
        }
        finally {
            try {
                process.kill(Number(readFileSync(join(directory, 'held.pid'), 'utf8')), 'SIGKILL');
            }
            catch {
                // gone already
            }
        }
    });

    it("rejects a command that can't start only once its output files are complete, however slowly they're finished", async () => {
        const finished: string[] = [];
        const slowly = (path: string) => new Writable({
            write(_chunk, _encoding, done) {
                done();
            },
            final(done) {
                setTimeout(() => {
                    finished.push(path);
                    done();
                }, 200);
            },
        });

        await expect(spawnWithTimeout(join(directory, 'no-such-agent'), [], {
            cwd: directory, env: process.env, stdout: join(directory, 'stdout'), stderr: join(directory, 'stderr'), timeoutMs: 60_000, openOutput: slowly,
        })).rejects.toThrow(/ENOENT/);

        expect(finished.sort()).toEqual([ join(directory, 'stderr'), join(directory, 'stdout') ]);
    });

    it("stops the agent, and rejects, when its output can't be saved, rather than wait for its timeout with its output going nowhere", async () => {
        const failing = () => new Writable({
            write(_chunk, _encoding, done) {
                done(Object.assign(new Error('no space left on device'), { code: 'ENOSPC' }));
            },
        });
        const started = Date.now();

        await expect(spawnWithTimeout(process.execPath, [ '-e', "process.stdout.write('x'.repeat(4 * 1024 * 1024)); setInterval(() => {}, 1000)" ], {
            cwd: directory, env: process.env, stdout: join(directory, 'stdout'), stderr: join(directory, 'stderr'), timeoutMs: 60_000, openOutput: failing,
        })).rejects.toThrow('no space left on device');
        expect(Date.now() - started).toBeLessThan(10_000);
    }, 30_000); // starts Node.js to print 4 MB, and stops it; a loaded runner takes seconds to start one

    it("rejects at once when its output can't be saved, though a process that left the group keeps that output open", async ({ onTestFinished }) => {
        const failing = () => new Writable({
            write(_chunk, _encoding, done) {
                done(Object.assign(new Error('no space left on device'), { code: 'ENOSPC' }));
            },
        });
        // a detached sleep, in a process group of its own, inherits stdout, and outlives its parent; it's stopped
        // however the spec ends, as its pid file is read before the directory is removed
        const held = join(directory, 'held.pid');
        onTestFinished(() => {
            try {
                process.kill(Number(readFileSync(held, 'utf8')), 'SIGKILL');
            }
            catch {
                // gone already, or never started
            }
        });
        const script = [
            "const sleep = require('child_process').spawn('sleep', [ '60' ], { detached: true, stdio: [ 'ignore', 'inherit', 'ignore' ] })",
            "require('fs').writeFileSync('held.pid', String(sleep.pid))",
            'sleep.unref()',
            "process.stdout.write('x'.repeat(4 * 1024 * 1024))",
            'setInterval(() => {}, 1000)',
        ].join('; ');
        const started = Date.now();

        await expect(spawnWithTimeout(process.execPath, [ '-e', script ], {
            cwd: directory, env: process.env, stdout: join(directory, 'stdout'), stderr: join(directory, 'stderr'), timeoutMs: 60_000, graceMs: 10_000,
            // only the output the detached process holds can't be saved
            openOutput: path => path.endsWith('stdout') ? failing() : createWriteStream(path),
        })).rejects.toThrow('no space left on device');
        // well within graceMs: the output that can't be saved is let go of at once, rather than waited for
        expect(Date.now() - started).toBeLessThan(3_000);
    }, 30_000); // starts Node.js and a detached sleep, and waits for what's left of graceMs, 10 s, to be skipped

    it('waits for the other output only as long as graceMs, when a process that left the group holds it', async ({ onTestFinished }) => {
        const failing = () => new Writable({
            write(_chunk, _encoding, done) {
                done(Object.assign(new Error('no space left on device'), { code: 'ENOSPC' }));
            },
        });
        const held = join(directory, 'held.pid');
        onTestFinished(() => {
            try {
                process.kill(Number(readFileSync(held, 'utf8')), 'SIGKILL');
            }
            catch {
                // gone already, or never started
            }
        });
        // a detached sleep holds stderr, the output that can be saved, and stdout's can't
        const script = [
            "const sleep = require('child_process').spawn('sleep', [ '60' ], { detached: true, stdio: [ 'ignore', 'ignore', 'inherit' ] })",
            "require('fs').writeFileSync('held.pid', String(sleep.pid))",
            'sleep.unref()',
            "process.stdout.write('o')",
            'setInterval(() => {}, 1000)',
        ].join('; ');
        const started = Date.now();

        await expect(spawnWithTimeout(process.execPath, [ '-e', script ], {
            cwd: directory, env: process.env, stdout: join(directory, 'stdout'), stderr: join(directory, 'stderr'), timeoutMs: 60_000, graceMs: 1_000,
            openOutput: path => path.endsWith('stdout') ? failing() : createWriteStream(path),
        })).rejects.toThrow('no space left on device');
        expect(Date.now() - started).toBeLessThan(5_000);
    }, 30_000); // starts Node.js and a detached sleep, and waits for graceMs, 1 s

    it('leaves no timer running once it has settled, whenever an output fails', () => {
        // in a process of its own, whose exit says whether anything was left running. An output that fails after the
        // command has closed; and one that fails a moment before its timeout, measured from the start, before the
        // agent's exit is seen, when the error and the timeout each arm a timer of their own
        const module = JSON.stringify(join(import.meta.dirname, '..', 'src', 'child-processes.ts'));
        for (const [ name, failAt, timeoutMs, runs ] of [ [ 'after it closed', 'start + 100', 60_000, '0' ], [ 'just before its timeout', 'start + 399', 400, '5000' ] ] as const) {
            const script = `import { Writable } from 'node:stream';
                import { spawnWithTimeout } from ${ module };
                const start = Date.now();
                const failing = () => new Writable({
                    write(_c, _e, done) { setTimeout(() => done(new Error('ENOSPC')), Math.max(0, ${ failAt } - Date.now())); },
                    final(done) { setTimeout(() => done(new Error('ENOSPC')), Math.max(0, ${ failAt } - Date.now())); },
                });
                await spawnWithTimeout(process.execPath, [ '-e', "process.stdout.write('o'); setTimeout(() => {}, ${ runs })" ], {
                    cwd: ${ JSON.stringify(directory) }, env: process.env, stdout: ${ JSON.stringify(join(directory, 'stdout')) }, stderr: ${ JSON.stringify(join(directory, 'stderr')) },
                    timeoutMs: ${ timeoutMs }, graceMs: 20_000, openOutput: path => path.endsWith('stdout') ? failing() : new Writable({ write(_c, _e, done) { done(); } }),
                }).catch(() => undefined);`;
            const started = Date.now();
            execFileSync(process.execPath, [ '--input-type=module', '-e', script ], { stdio: 'ignore', timeout: 60_000 });

            expect(Date.now() - started, `an output failing ${ name }`).toBeLessThan(10_000);
        }
    }, 120_000); // starts two Node.js processes, each of which runs to its own timeout, of 400 ms and 5 s

    it("keeps all of the other output when one can't be saved, however slowly the other is written", async () => {
        const failing = () => new Writable({
            write(_chunk, _encoding, done) {
                done(Object.assign(new Error('no space left on device'), { code: 'ENOSPC' }));
            },
        });
        // the command's own bytes, as Node.js may print a warning of its own on stderr too
        let kept = 0;
        const slowly = () => new Writable({
            write(chunk: Buffer, _encoding, done) {
                setTimeout(() => {
                    kept += chunk.toString().split('').filter(character => character === '#').length;
                    done();
                }, 50);
            },
        });

        // all of stderr first, then a byte of stdout, whose file fails
        await expect(spawnWithTimeout(process.execPath, [ '-e', "process.stderr.write('#'.repeat(1_000_000), () => process.stdout.write('o', () => setInterval(() => {}, 1000)))" ], {
            cwd: directory, env: process.env, stdout: join(directory, 'stdout'), stderr: join(directory, 'stderr'), timeoutMs: 60_000, graceMs: 5_000,
            openOutput: path => path.endsWith('stdout') ? failing() : slowly(),
        })).rejects.toThrow('no space left on device');
        expect(kept).toBe(1_000_000);
    }, 30_000); // writes 1 MB through a writer that takes 50 ms a chunk, after starting Node.js

    it("rejects, rather than throws, when the command can't start for a reason spawn throws, such as a working directory that's a file", async () => {
        writeFileSync(join(directory, 'a-file'), '');
        let thrown: unknown;
        let promise: Promise<unknown> | undefined;
        try {
            promise = spawnWithTimeout('sh', [ '-c', 'true' ], { cwd: join(directory, 'a-file'), env: process.env, stdout: join(directory, 'stdout'), stderr: join(directory, 'stderr'), timeoutMs: 60_000 });
        }
        catch (error) {
            thrown = error;
        }

        expect(thrown).toBeUndefined();
        await expect(promise).rejects.toThrow(/ENOTDIR/);
    });

    it("leaves nothing running when a command can't start, which would keep the harness alive until the command's timeout", () => {
        // in a process of its own, whose exit says whether anything was left running
        const script = `import { spawnWithTimeout } from ${ JSON.stringify(join(import.meta.dirname, '..', 'src', 'child-processes.ts')) };
            await spawnWithTimeout('/no-such-agent', [], { cwd: ${ JSON.stringify(directory) }, env: process.env, stdout: ${ JSON.stringify(join(directory, 'stdout')) }, stderr: ${ JSON.stringify(join(directory, 'stderr')) }, timeoutMs: 60_000 }).catch(() => undefined);`;
        const started = Date.now();
        execFileSync(process.execPath, [ '--input-type=module', '-e', script ], { stdio: 'ignore', timeout: 30_000 });

        expect(Date.now() - started).toBeLessThan(10_000);
    }, 40_000); // starts a Node.js process that loads TypeScript, whose exit says whether anything was left running

    it('stops every process the agent left in its group when it exits in time, so none of them goes on changing its working copy', async () => {
        // as in the spec below: the FIFO's reader ends when the child that holds it exits, which an agent's exit alone
        // doesn't make it do. The agent waits, on a FIFO of its own, until its child holds the first, so that it can't
        // be stopped before it has opened it
        const fifo = join(directory, 'left');
        const ready = join(directory, 'ready');
        execFileSync('mkfifo', [ fifo ]);
        execFileSync('mkfifo', [ ready ]);
        const childExited = new Promise<void>((resolve, reject) => {
            createReadStream(fifo).on('error', reject).on('end', resolve).resume();
        });

        const result = await run(`( exec 3> '${ fifo }'; echo > '${ ready }'; exec sleep 60 ) 1>/dev/null 2>&1 & read _ < '${ ready }'; exit 0`, 10_000);
        await childExited;

        expect(result).toMatchObject({ exitCode: 0, timedOut: false });
    }, 15_000); // starts a shell and a process of its own, and waits for each to open a FIFO

    it('stops the agent, and every process it started, when it runs out of time, and says it timed out', async () => {
        // the agent's child holds the write end of a FIFO, and nothing else does, so the reader's end of it comes exactly
        // when the child exits, however long its new parent takes to reap it. A child the harness doesn't stop would
        // hold it for 60 seconds, and fail the spec on vitest's timeout instead
        const fifo = join(directory, 'held');
        execFileSync('mkfifo', [ fifo ]);
        const childExited = new Promise<void>((resolve, reject) => {
            createReadStream(fifo).on('error', reject).on('end', resolve).resume();
        });

        const result = await run(`sleep 60 3> '${ fifo }' & wait`, 500);
        await childExited;

        expect(result.timedOut).toBe(true);
    });
});

describe('versionOf', () => {

    let bin: string;

    beforeEach(() => {
        bin = mkdtempSync(join(tmpdir(), 'skill-evaluator-version-'));
    });
    afterEach(() => rmSync(bin, { recursive: true, force: true }));

    it("records what the agent's --version prints, trimmed, and nothing it prints on standard error", () => {
        writeFileSync(join(bin, 'agent'), '#!/bin/sh\n[ "$1" = --version ] && echo "  kiro-cli 3.5.0" && echo "a warning" >&2\n', { mode: 0o755 });

        expect(versionOf({ executable: join(bin, 'agent') })).toBe('kiro-cli 3.5.0');
    });

    it("keeps every line of a version that's more than one, as Copilot's is", () => {
        writeFileSync(join(bin, 'agent'), "#!/bin/sh\nprintf 'GitHub Copilot CLI 1.0.114.\\nRun copilot update to check for updates.\\n'\n", { mode: 0o755 });

        expect(versionOf({ executable: join(bin, 'agent') })).toBe('GitHub Copilot CLI 1.0.114.\nRun copilot update to check for updates.');
    });

    it("says 'not installed' when the agent can't start, or --version fails", () => {
        writeFileSync(join(bin, 'failing'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });

        expect(versionOf({ executable: join(bin, 'no-such-agent') })).toBe('not installed');
        expect(versionOf({ executable: join(bin, 'failing') })).toBe('not installed');
    });
});

describe('preflightProblems', () => {

    const config = { models: { kiro: 'claude-sonnet-5.5', copilot: '' }, apiServer: { port: 4170 }, runTimeoutMinutes: 1, testTimeoutMinutes: 1 };

    it("lets a Kiro-only run start without Copilot's pin, token or CLI, and checks only Kiro's", () => {
        expect(preflightProblems([ 'kiro' ], config, { KIRO_API_KEY: 'key' }, { home: '/nowhere', sandboxProblems: () => [] })).toEqual([]);
        expect(preflightProblems([ 'kiro' ], { ...config, models: { kiro: '', copilot: '' } }, {}, { home: '/nowhere', sandboxProblems: () => [] })).toEqual([
            'pin the model of kiro in integration/skill-evaluator/config.json before the runs',
            'Kiro needs KIRO_API_KEY: each run has its own KIRO_HOME, without your login',
        ]);
    });

    it("checks Copilot's pin and token when it runs", () => {
        expect(preflightProblems([ 'copilot' ], config, { KIRO_API_KEY: 'key' }, { home: '/nowhere', sandboxProblems: () => [] })).toEqual([
            'pin the model of copilot in integration/skill-evaluator/config.json before the runs',
            'Copilot needs COPILOT_GITHUB_TOKEN, with a token that can use Copilot: each run has its own COPILOT_HOME and HOME, without your login, and gets no GH_TOKEN',
        ]);
    });

    it("lists the pins in the order of the agents it's given, then Kiro's credential before Copilot's, then Copilot's personal skills, then the sandbox", () => {
        const home = mkdtempSync(join(tmpdir(), 'skill-evaluator-preflight-'));
        try {
            mkdirSync(join(home, '.agents', 'skills'), { recursive: true });

            expect(preflightProblems([ 'copilot', 'kiro' ], { ...config, models: { kiro: '', copilot: '' } }, {}, { home, sandboxProblems: () => [ "sandbox-exec can't start here" ] })).toEqual([
                'pin the model of copilot and kiro in integration/skill-evaluator/config.json before the runs',
                'Kiro needs KIRO_API_KEY: each run has its own KIRO_HOME, without your login',
                'Copilot needs COPILOT_GITHUB_TOKEN, with a token that can use Copilot: each run has its own COPILOT_HOME and HOME, without your login, and gets no GH_TOKEN',
                `Copilot reads personal skills from ${ join(home, '.agents', 'skills') }, which COPILOT_HOME doesn't cover: move it aside for the evaluation`,
                "sandbox-exec can't start here",
            ]);
        }
        finally {
            rmSync(home, { recursive: true, force: true });
        }
    });

    it("refuses to start where the harness's checks can't run sandboxed", () => {
        expect(preflightProblems([ 'kiro' ], config, { KIRO_API_KEY: 'key' }, { home: '/nowhere', sandboxProblems: () => [ "sandbox-exec can't start here" ] }))
            .toEqual([ "sandbox-exec can't start here" ]);
    });
});

describe('modelProblem', () => {

    it('accepts the model the stream reports when it is the pinned one', () => {
        expect(modelProblem('claude-opus-5.5', [ 'claude-opus-5.5' ])).toEqual({ stop: undefined, unreported: false });
    });

    it('stops the evaluation when the stream reports another model, and names both', () => {
        expect(modelProblem('claude-opus-5.5', [ 'claude-sonnet-5' ])).toEqual({
            stop: 'the run used claude-sonnet-5, but config.json pins claude-opus-5.5',
            unreported: false,
        });
    });

    it('stops the evaluation when the stream reports the pinned model and another, naming every model that differs', () => {
        expect(modelProblem('claude-opus-5.5', [ 'claude-opus-5.5', 'gpt-5.4', 'gpt-6' ])).toEqual({
            stop: 'the run used gpt-5.4, gpt-6, but config.json pins claude-opus-5.5',
            unreported: false,
        });
    });

    it("flags a stream that doesn't report a model, without stopping", () => {
        expect(modelProblem('claude-opus-5.5', [])).toEqual({ stop: undefined, unreported: true });
    });

    it('takes any models the stream reports when the pin is "auto", for the robustness check', () => {
        expect(modelProblem('auto', [ 'claude-sonnet-5.5' ])).toEqual({ stop: undefined, unreported: false });
        expect(modelProblem('auto', [ 'claude-sonnet-5.5', 'gpt-5.4' ])).toEqual({ stop: undefined, unreported: false });
        expect(modelProblem('auto', [])).toEqual({ stop: undefined, unreported: true });
    });
});

describe('sandboxed', () => {

    const paths = { writable: [ '/work/runs/x', '/var/folders/x/T' ], readable: [ '/Users/me/.npm', '/Users/me/.nvm/versions/node/v24.15.0' ], home: '/Users/me' };

    it("runs the harness's commands under sandbox-exec, with the profile of the run's paths", () => {
        expect(sandboxed('npm', [ 'test' ], paths)).toEqual({
            command: '/usr/bin/sandbox-exec',
            args: [ '-p', sandboxProfile(paths), 'npm', 'test' ],
        });
    });

    it("writes only in the run's directory and TMPDIR, reads nothing in HOME outside them, npm's cache and Node.js, and reaches only localhost", () => {
        expect(sandboxProfile(paths)).toBe([
            '(version 1)',
            '(allow default)',
            '(deny file-write*)',
            '(allow file-write* (subpath "/work/runs/x") (subpath "/var/folders/x/T") (literal "/dev/null") (regex #"^/dev/tty") (regex #"^/dev/fd/"))',
            '(deny file-read* (subpath "/Users/me"))',
            '(allow file-read-metadata (subpath "/Users/me"))',
            '(allow file-read* (subpath "/work/runs/x") (subpath "/var/folders/x/T") (subpath "/Users/me/.npm") (subpath "/Users/me/.nvm/versions/node/v24.15.0"))',
            '(deny network*)',
            '(allow network-outbound (remote ip "localhost:*"))',
            '(allow network-bind network-inbound (local ip "localhost:*"))',
            '(allow network-outbound (remote unix-socket (path-literal "/private/var/run/mDNSResponder")))',
        ].join('\n'));
    });

    it('refuses a path whose name would break out of the profile', () => {
        expect(() => sandboxProfile({ ...paths, writable: [ '/work/runs/x") (subpath "/' ] })).toThrow(/can't be put in a sandbox profile/);
        expect(() => sandboxProfile({ ...paths, readable: [ '/Users/me/.npm")' ] })).toThrow(/can't be put in a sandbox profile/);
        expect(() => sandboxProfile({ ...paths, home: '/Users/"me' })).toThrow(/can't be put in a sandbox profile/);
    });

    it("lets the checks read npm's cache and wherever Node.js is installed, which may be in HOME, as with nvm", () => {
        const nvm = '/Users/me/.nvm/versions/node/v24.15.0/bin/node';

        expect(sandboxPathsOf({ HOME: '/Users/me', TMPDIR: '/var/folders/x/T/' }, '/work/runs/x', nvm)).toEqual(paths);
        expect(sandboxPathsOf({ HOME: '/Users/me', TMPDIR: '/var/folders/x/T/', npm_config_cache: '/work/npm-cache' }, '/work/runs/x', nvm).readable)
            .toEqual([ '/work/npm-cache', '/Users/me/.nvm/versions/node/v24.15.0' ]);
    });

    it("opens a working copy whose real path it's given as that path, without resolving it again, so one that became a link since opens nothing else", () => {
        const root = mkdtempSync(join(tmpdir(), 'skill-evaluator-real-'));
        try {
            mkdirSync(join(root, 'elsewhere'));
            symlinkSync(join(root, 'elsewhere'), join(root, 'run'));

            expect(sandboxPathsOf({ HOME: '/Users/me', TMPDIR: '/var/folders/x/T/' }, join(root, 'run'), process.execPath, true).writable[0]).toBe(join(root, 'run'));
            expect(sandboxPathsOf({ HOME: '/Users/me', TMPDIR: '/var/folders/x/T/' }, join(root, 'run'), process.execPath).writable[0]).toBe(realpathSync(join(root, 'elsewhere')));
        }
        finally {
            rmSync(root, { recursive: true, force: true });
        }
    });

    it("lets the checks read the npm cache they use, ~/.npm, since they don't get the agents' shared cache in <work>", () => {
        const harness = { HOME: '/Users/me', TMPDIR: '/var/folders/x/T/', npm_config_cache: '/work/npm-cache' };
        const checks = RunEnvironment.of('/work/runs/x', {}).forChecks(harness);

        expect(checks.npm_config_cache).toBeUndefined();
        expect(checks.HOME).toBe('/Users/me');
        expect(sandboxPathsOf(checks, '/work/runs/x', '/Users/me/.nvm/versions/node/v24.15.0/bin/node').readable)
            .toEqual([ '/Users/me/.npm', '/Users/me/.nvm/versions/node/v24.15.0' ]);
    });

    describe('checksSandboxFor', () => {

        it("is sandbox-exec, which wraps the command with the profile of the run's paths", () => {
            expect(checksSandboxFor('darwin').wrap('npm', [ 'test' ], paths)).toEqual({ command: SANDBOX_EXEC, args: [ '-p', sandboxProfile(paths), 'npm', 'test' ] });
            expect(checksSandboxFor('darwin', { executable: '/tmp/sandbox-exec' }).wrap('npm', [ 'test' ], paths).command).toBe('/tmp/sandbox-exec');
        });

        it('is sandbox-exec on every platform so far, which says where it is not there', () => {
            expect(checksSandboxFor('linux', { start: () => undefined }).problems()).toEqual(sandboxProblems('linux'));
            expect(checksSandboxFor('darwin', { start: () => undefined }).problems()).toEqual([]);
        });

        it("tells sandbox-exec's refusal, an exit with 71 and its reason on standard error, from a command that failed", () => {
            const { refusalOf } = checksSandboxFor('darwin');

            expect(refusalOf(71, 'sandbox-exec: sandbox_apply: Operation not permitted\n')).toBe('sandbox-exec: sandbox_apply: Operation not permitted');
            expect(refusalOf(71, 'npm ERR! something else\n')).toBeUndefined();
            expect(refusalOf(1, 'sandbox-exec: sandbox_apply: Operation not permitted\n')).toBeUndefined();
            expect(refusalOf(null, '')).toBeUndefined();
        });
    });

    it("refuses to start the runs when sandbox-exec can't start, as inside another sandbox, unless it's given --unsandboxed", () => {
        const refused = () => { throw new Error('sandbox-exec: sandbox_apply: Operation not permitted'); };

        expect(sandboxProblems('darwin', refused)).toEqual([
            "the harness runs tsc and npm test under sandbox-exec, which can't start here (sandbox-exec: sandbox_apply: Operation not permitted): run the evaluation from your own terminal, outside any sandbox, or pass --unsandboxed to run them without one",
        ]);
        expect(sandboxProblems('darwin', () => undefined)).toEqual([]);
    });

    it("refuses to run the checks where there's no sandbox-exec, unless it's given --unsandboxed", () => {
        expect(sandboxProblems('linux', () => undefined)).toEqual([
            "the harness runs tsc and npm test under sandbox-exec, which linux doesn't have: pass --unsandboxed to run them without a sandbox",
        ]);
    });

    it('runs the checks without a sandbox, given --unsandboxed, only where sandbox-exec is not available', () => {
        const refused = () => { throw new Error('sandbox-exec: sandbox_apply: Operation not permitted'); };

        expect(checksSandbox('linux', { unsandboxed: true })).toEqual({ problems: [], checks: { unsandboxed: true } });
        expect(checksSandbox('darwin', { unsandboxed: true, start: refused })).toEqual({ problems: [], checks: { unsandboxed: true } });
        expect(checksSandbox('darwin', { unsandboxed: true, start: () => undefined })).toEqual({ problems: [], checks: { unsandboxed: false } });
        expect(checksSandbox('linux', { unsandboxed: false })).toEqual({ problems: sandboxProblems('linux'), checks: { unsandboxed: false } });
    });

    const canSandbox = process.platform === 'darwin' && (() => {
        try {
            execFileSync(SANDBOX_EXEC, [ '-p', '(version 1)(allow default)', '/usr/bin/true' ], { stdio: 'ignore' });
            return true;
        }
        catch {
            return false;
        }
    })();

    // sandbox-exec can't start inside another sandbox, such as the one a coding agent runs its commands in
    describe.runIf(canSandbox)('under sandbox-exec', () => {

        let directory: string;
        const outside = join(homedir(), `.skill-evaluator-sandbox-check-${ process.pid }`);

        beforeEach(() => {
            directory = realpathSync(mkdtempSync(join(tmpdir(), 'skill-evaluator-sandbox-')));
            writeFileSync(join(directory, 'inside'), 'inside\n');
        });
        afterEach(() => {
            rmSync(directory, { recursive: true, force: true });
            rmSync(outside, { force: true });
        });

        const check = (command: string, args: string[]) => resultOf(command, args, directory, join(directory, 'check.log'), 1);

        it('lets a command write in its directory, but not in the home directory', () => {
            const { command, args } = sandboxed('/bin/sh', [ '-c', `echo inside > ${ directory }/written; echo outside > ${ outside } || true` ], sandboxPathsOf(process.env, directory));
            execFileSync(command, args, { stdio: 'ignore' });

            expect(readFileSync(join(directory, 'written'), 'utf8')).toBe('inside\n');
            expect(existsSync(outside)).toBe(false);
        });

        it("fails a check that reads a file in HOME outside the run, and lets it read the run's own files", () => {
            writeFileSync(outside, 'secret\n');

            const read = check('/bin/cat', [ outside ]);
            expect(read).toMatchObject({ sandboxed: true });
            expect(read.exitCode).not.toBe(0);
            expect(read.log).toMatch(/Operation not permitted/);
            expect(check('/bin/cat', [ join(directory, 'inside') ])).toMatchObject({ exitCode: 0, log: 'inside\n' });
        });

        it('fails a check that reaches a host other than localhost, and lets it reach a server on localhost and 127.0.0.1', () => {
            const script = [
                "const server = require('node:http').createServer((request, response) => response.end('ok'));",
                "server.listen(0, '127.0.0.1', async () => {",
                '    const { port } = server.address();',
                '    const reached = url => fetch(url).then(response => response.text(), () => undefined);',
                '    const local = [ await reached(`http://127.0.0.1:${ port }/`), await reached(`http://localhost:${ port }/`) ];',
                "    const remote = await reached('https://example.com/');",
                '    console.log(JSON.stringify({ local, remote: remote !== undefined }));',
                '    server.close();',
                '});',
            ].join('\n');

            const result = check(process.execPath, [ '-e', script ]);

            expect(result.exitCode).toBe(0);
            expect(JSON.parse(result.log)).toEqual({ local: [ 'ok', 'ok' ], remote: false });
        });

        it("lets a check given its directory's real path write only there, though its directory has become a link to elsewhere", () => {
            // in the home directory, since the system's temporary directory, which holds the run's, is the checks' TMPDIR
            const elsewhere = join(homedir(), `.skill-evaluator-elsewhere-${ process.pid }`);
            mkdirSync(elsewhere);
            const link = join(dirname(directory), `${ basename(directory) }-moved`);
            try {
                symlinkSync(elsewhere, link);

                const written = resultOf('/bin/sh', [ '-c', `echo inside > ${ directory }/written; echo moved > written` ], link, join(directory, 'check.log'), 1, { realDirectory: directory });

                expect(written.exitCode).not.toBe(0);
                expect(readFileSync(join(directory, 'written'), 'utf8')).toBe('inside\n');
                expect(existsSync(join(elsewhere, 'written'))).toBe(false);
            }
            finally {
                rmSync(link, { force: true });
                rmSync(elsewhere, { recursive: true, force: true });
            }
        });

        it('starts npm, with HOME unreadable', () => {
            expect(check('npm', [ '--version' ])).toMatchObject({ exitCode: 0, sandboxed: true });
        });
    });
});

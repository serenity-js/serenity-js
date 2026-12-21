import { execFileSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AgentRuns, type StartAgent } from '../src/agent-runs.ts';
import { ToolDirectories } from '../src/agent-tools.ts';
import { type AgentHomes, prepareAgentHomes } from '../src/agents/index.ts';
import { CaseProjects } from '../src/case-references.ts';
import { run } from '../src/child-processes.ts';
import { nodeFilesystem } from '../src/filesystem.ts';
import { ResultsDirectory } from '../src/results/results-directory.ts';
import type { PlannedRun } from '../src/results/schemas.ts';
import { RunRepository } from '../src/run-repository.ts';
import { Specs } from '../src/specs.ts';
import { Work } from '../src/work.ts';
import { WorkingCopyPaths } from '../src/working-copy-paths.ts';

const FIXTURE = join(import.meta.dirname, 'fixtures', 'specs');
const urls = { mathjs: 'http://127.0.0.1:4170/v4/', frankfurter: 'http://127.0.0.1:4170/v1' };
/** The local API server, as a run sees it: its URLs, and no request made of it */
const server = { port: 4170, urls, requests: () => [] };
const template = { name: 'greeter', scripts: { test: 'cross-env GREETINGS_API=https://api.example.com mocha' } };

/** How the agent double was started, and what it saw of the working copy when it was */
interface Started {
    command: string;
    args: string[];
    cwd: string;
    env: NodeJS.ProcessEnv;
    stdout: string;
    stderr: string;
    timeoutMs: number;
    /** The working copy's package.json and src/visitors.ts, as the agent found them, and whether an earlier run's src/farewell.ts was there */
    found: { manifest: string, visitors: string | undefined, farewell: boolean };
}

describe("an agent's run", () => {

    let root: string;
    let prepared: string;
    let work: string;
    let out: string;
    let started: Started[];
    const host = { PATH: '/usr/bin:/bin', HOME: '/home/user', KIRO_API_KEY: 'kiro-key', COPILOT_GITHUB_TOKEN: 'github_pat_1', GH_TOKEN: 'gho_1' };

    // the agent's own git, with none of the user's configuration
    const agentGit = (cwd: string, ...gitArgs: string[]) => execFileSync('git', [ '-c', 'user.name=agent', '-c', 'user.email=agent@localhost', '-c', 'commit.gpgsign=false', ...gitArgs ], {
        cwd, stdio: 'ignore', env: { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
    });

    /** An agent that streams a line, writes to stderr, changes the project, commits part of it, and exits */
    const agent = (exitCode = 0, timedOut = false): StartAgent => async (command, args, options) => {
        started.push({
            command, args, ...options,
            found: {
                manifest: readFileSync(join(options.cwd, 'package.json'), 'utf8'),
                visitors: existsSync(join(options.cwd, 'src', 'visitors.ts')) ? readFileSync(join(options.cwd, 'src', 'visitors.ts'), 'utf8') : undefined,
                farewell: existsSync(join(options.cwd, 'src', 'farewell.ts')),
            },
        });
        writeFileSync(options.stdout, '{"type":"runStarted"}\n');
        writeFileSync(options.stderr, 'warming up\n');
        mkdirSync(join(options.cwd, 'src'), { recursive: true });
        writeFileSync(join(options.cwd, 'src', 'greeting.ts'), 'export const greeting = (name: string) => `Hello, ${ name }!`;\n');
        agentGit(options.cwd, 'add', 'src/greeting.ts');
        agentGit(options.cwd, 'commit', '--quiet', '-m', 'greet');
        writeFileSync(join(options.cwd, 'src', 'farewell.ts'), 'export const farewell = "Bye";\n');
        // what the project's code and tests write, in its directories and its ignored paths, as project.json names them
        mkdirSync(join(options.cwd, 'visitors'), { recursive: true });
        writeFileSync(join(options.cwd, 'visitors', 'ada.json'), '{}\n');
        mkdirSync(join(options.cwd, 'reports'), { recursive: true });
        writeFileSync(join(options.cwd, 'reports', 'index.html'), '<html></html>\n');
        mkdirSync(join(options.cwd, 'node_modules', 'left-pad'), { recursive: true });
        writeFileSync(join(options.cwd, 'node_modules', 'left-pad', 'index.js'), 'module.exports = 1;\n');
        return { exitCode, durationMs: 1234, timedOut };
    };

    const runsWith = (startAgent: StartAgent, overrides: Partial<ReturnType<typeof nodeFilesystem>> = {}) => {
        const filesystem = { ...nodeFilesystem(), ...overrides };
        return new AgentRuns({
            projects: new CaseProjects({ filesystem, paths: new WorkingCopyPaths(filesystem) }),
            filesystem,
            repository: new RunRepository({ run, filesystem, host, repositories: new Work(work).repositories }),
            prepareHomes: (directory, npmCache, tools, temporary): AgentHomes => prepareAgentHomes(directory, npmCache, tools, temporary),
            temporaryDirectory: id => join(root, 'tmp', id),
            tools: ToolDirectories.of([], '/home/user'),
            locate: () => undefined,
            startAgent,
            work: new Work(work),
            results: new ResultsDirectory(out, filesystem),
            models: { kiro: 'claude-sonnet-5.5', copilot: 'auto' },
            runTimeoutMinutes: 30,
            host,
        });
    };

    const specs = () => Specs.read(FIXTURE, () => '');
    const planned = (agent: PlannedRun['agent'] = 'kiro'): PlannedRun => ({ id: 'aaaa0001', agent, case: 'greet-a-visitor', repeat: 1, order: 1 });
    const perform = (startAgent: StartAgent, run = planned()) => {
        const read = specs();
        const found = read.cases.get(run.case)!;
        return runsWith(startAgent).perform(run, found, read.projects.get(found.definition.project)!, runsWith(startAgent).prepared(prepared), server);
    };

    beforeEach(() => {
        root = mkdtempSync(join(tmpdir(), 'skill-evaluator-agent-runs-'));
        prepared = join(root, 'prepared');
        work = join(root, 'work');
        out = join(root, 'out');
        started = [];
        mkdirSync(join(prepared, 'node_modules'), { recursive: true });
        writeFileSync(join(prepared, 'package.json'), `${ JSON.stringify(template, null, 2) }\n`);
    });
    afterEach(() => rmSync(root, { recursive: true, force: true }));

    it("starts the agent in a working copy of its own, in <work>, with the project's fixture and replacements made", async () => {
        await perform(agent());

        expect(started[0].cwd).toBe(new Work(work).run('aaaa0001'));
        expect(started[0].found.manifest).toContain('GREETINGS_API=http://127.0.0.1:4170/v4/ mocha');
        expect(started[0].found.visitors).toBe(readFileSync(join(FIXTURE, 'projects', 'greeter', 'fixture', 'src', 'visitors.ts'), 'utf8'));
        expect(readFileSync(join(prepared, 'package.json'), 'utf8')).toContain('https://api.example.com');
    });

    it("gives the agent the case's prompt and the pinned model, as its adapter's command line has them", async () => {
        await perform(agent());

        expect(started[0].command).toBe('kiro-cli');
        expect(started[0].args).toEqual(expect.arrayContaining([ '--model', 'claude-sonnet-5.5', 'Greet each visitor by name, and add a test for it.\n' ]));
        expect(started[0].timeoutMs).toBe(30 * 60_000);
    });

    it("gives the agent the directories its project's project.json names, in its working copy, with its own homes and only its own credential", async () => {
        await perform(agent());

        const { env, cwd } = started[0];
        expect(env.VISITORS_DIR).toBe(join(cwd, 'visitors'));
        expect(env.HOME).toBe(join(new Work(work).homes('aaaa0001'), 'home'));
        expect(env.TMPDIR).toBe(join(root, 'tmp', 'aaaa0001'));
        // the run's TMPDIR isn't kept once it's done, since it's outside --work
        expect(existsSync(join(root, 'tmp', 'aaaa0001'))).toBe(false);
        expect(env.KIRO_API_KEY).toBe('kiro-key');
        expect(Object.keys(env)).not.toContain('COPILOT_GITHUB_TOKEN');
        expect(Object.keys(env)).not.toContain('GH_TOKEN');
    });

    it("saves the agent's stream and log in the run's results, and the diff of what it changed, committed or not, and nothing installed, or written by the project's code and tests", async () => {
        await perform(agent());

        const files = new ResultsDirectory(out, nodeFilesystem()).run('aaaa0001');
        expect(readFileSync(files.stream, 'utf8')).toBe('{"type":"runStarted"}\n');
        expect(readFileSync(files.agentLog, 'utf8')).toBe('warming up\n');
        const diff = readFileSync(files.diff, 'utf8');
        expect(diff).toContain('+++ b/src/greeting.ts');
        expect(diff).toContain('+++ b/src/farewell.ts');
        expect(diff).not.toContain('node_modules');
        expect(diff).not.toContain('visitors/ada.json');
        expect(diff).not.toContain('reports/index.html');
        expect(diff).not.toContain('visitors.ts');
    });

    it("says the agent changed something when its diff has a change, and nothing when it's empty", async () => {
        const nothing: StartAgent = async (command, args, options) => {
            writeFileSync(options.stdout, '{"type":"runStarted"}\n');
            writeFileSync(options.stderr, '');
            return { exitCode: 0, durationMs: 1, timedOut: false };
        };

        expect((await perform(agent())).changed).toBe(true);
        expect((await perform(nothing)).changed).toBe(false);
        expect(readFileSync(new ResultsDirectory(out, nodeFilesystem()).run('aaaa0001').diff, 'utf8')).toBe('');
    });

    it('says the agent changed something when it only deleted a file, and nothing when it only wrote where the diff leaves out', async () => {
        const deleting: StartAgent = async (command, args, options) => {
            writeFileSync(options.stdout, '{"type":"runStarted"}\n');
            writeFileSync(options.stderr, '');
            rmSync(join(options.cwd, 'package.json'));
            return { exitCode: 0, durationMs: 1, timedOut: false };
        };
        const installing: StartAgent = async (command, args, options) => {
            writeFileSync(options.stdout, '{"type":"runStarted"}\n');
            writeFileSync(options.stderr, '');
            mkdirSync(join(options.cwd, 'node_modules', 'left-pad'), { recursive: true });
            writeFileSync(join(options.cwd, 'node_modules', 'left-pad', 'index.js'), 'module.exports = 1;\n');
            return { exitCode: 0, durationMs: 1, timedOut: false };
        };

        expect((await perform(deleting)).changed).toBe(true);
        expect((await perform(installing)).changed).toBe(false);
    });

    it('reads what the pattern rules score of the run as soon as its diff is made, before anything else runs in its working copy', async () => {
        const performed = await perform(agent());

        expect(performed.change.files.map(({ path, addedLines }) => `${ path } ${ [ ...addedLines ].join(',') }`)).toEqual([ 'src/farewell.ts 1', 'src/greeting.ts 1' ]);
        expect(performed.change.before.map(({ path }) => path)).toEqual([ 'src/visitors.ts' ]);
    });

    it('redacts the credentials it passed to the agent, by value, from every file it saves: the stream, the log, the diff and the test commands in shell.json', async () => {
        const leaking: StartAgent = async (command, args, options) => {
            const finished = await agent()(command, args, options);
            const shellCommand = 'KIRO_API_KEY=kiro-key npm test';
            writeFileSync(options.stdout, `${ [
                { type: 'runStarted', data: { payloadSchema: 'acp' } },
                { type: 'sessionUpdate', data: { update: { sessionUpdate: 'tool_call', toolCallId: '1', kind: 'execute', rawInput: { command: shellCommand } } } },
                { type: 'sessionUpdate', data: { update: { sessionUpdate: 'tool_call_update', toolCallId: '1', status: 'completed', rawOutput: 'zsh:1: operation not permitted: /tmp/x kiro-key' } } },
            ].map(event => JSON.stringify(event)).join('\n') }\n`);
            writeFileSync(options.stderr, 'Bad credentials for kiro-key\n');
            writeFileSync(join(options.cwd, 'src', 'farewell.ts'), 'export const key = "kiro-key";\n');
            return finished;
        };

        const performed = await perform(leaking);

        const files = new ResultsDirectory(out, nodeFilesystem()).run('aaaa0001');
        for (const file of [ files.stream, files.agentLog, files.diff, files.shell ]) {
            expect(readFileSync(file, 'utf8')).not.toContain('kiro-key');
        }
        expect(readFileSync(files.stream, 'utf8')).toContain('KIRO_API_KEY=[redacted] npm test');
        expect(readFileSync(files.agentLog, 'utf8')).toBe('Bad credentials for [redacted]\n');
        expect(readFileSync(files.diff, 'utf8')).toContain('export const key = "[redacted]"');
        expect(JSON.parse(readFileSync(files.shell, 'utf8')).testCommands).toEqual([ 'KIRO_API_KEY=[redacted] npm test' ]);
        expect(performed.testCommands).toEqual([ 'KIRO_API_KEY=[redacted] npm test' ]);
        expect(performed.credentials).toEqual([ 'kiro-key' ]);
    });

    it("names only its own agent's credential, and saves a stream that has none as it is", async () => {
        const performed = await perform(agent(), planned('copilot'));

        expect(performed.credentials).toEqual([ 'github_pat_1' ]);
        expect(readFileSync(new ResultsDirectory(out, nodeFilesystem()).run('aaaa0001').stream, 'utf8')).toBe('{"type":"runStarted"}\n');
    });

    it('says how the agent did, and which variables its environment held, without their values', async () => {
        const performed = await perform(agent(3, true));

        expect(performed).toMatchObject({ id: 'aaaa0001', exitCode: 3, timedOut: true, durationMs: 1234 });
        expect(performed.environment).toEqual([ ...performed.environment ].sort());
        expect(performed.environment).toEqual(expect.arrayContaining([ 'HOME', 'KIRO_API_KEY', 'KIRO_HOME', 'PATH', 'VISITORS_DIR' ]));
        expect(performed.environment.join()).not.toContain('kiro-key');
    });

    it("still saves the diff of what the agent changed when its run fails, such as when its output can't be saved, and says why it failed", async () => {
        const failing: StartAgent = async (command, args, options) => {
            await agent()(command, args, options);
            throw new Error('no space left on device');
        };

        await expect(perform(failing)).rejects.toThrow('no space left on device');

        expect(readFileSync(new ResultsDirectory(out, nodeFilesystem()).run('aaaa0001').diff, 'utf8')).toContain('+++ b/src/farewell.ts');
    });

    it("says why the agent's run failed as well as why its diff was refused, when both fail", async () => {
        const failing: StartAgent = async (command, args, options) => {
            await agent()(command, args, options);
            mkdirSync(join(options.cwd, 'app', '.git'), { recursive: true });
            throw new Error('no space left on device');
        };

        await expect(perform(failing)).rejects.toThrow(/^the agent left a repository in app\/\.git, .*; and the agent's run failed: no space left on device$/);
    });

    it("starts each run from a copy of the prepared project that keeps an executable's mode, and a link as it is", async () => {
        mkdirSync(join(prepared, 'node_modules', '.bin'), { recursive: true });
        writeFileSync(join(prepared, 'node_modules', '.bin', 'tool'), '#!/bin/sh\n', { mode: 0o755 });
        chmodSync(join(prepared, 'node_modules', '.bin', 'tool'), 0o755);
        symlinkSync('../left-pad/index.js', join(prepared, 'node_modules', '.bin', 'pad'));
        const seen: { mode?: number, link?: string } = {};
        const looking: StartAgent = async (command, args, options) => {
            seen.mode = statSync(join(options.cwd, 'node_modules', '.bin', 'tool')).mode & 0o777;
            seen.link = readlinkSync(join(options.cwd, 'node_modules', '.bin', 'pad'));
            return agent()(command, args, options);
        };

        await perform(looking);

        expect(seen).toEqual({ mode: 0o755, link: '../left-pad/index.js' });
    });

    it("says what the agent's sandbox refused its shell commands outside the working copy, however the path to the working copy is spelled", async () => {
        // what npm printed in a recorded run, when the sandbox wouldn't let it read its own installation
        const npm = /Error: Cannot read package config [^\\"]*operation not permitted\./.exec(readFileSync(join(import.meta.dirname, 'fixtures', 'copilot-cli.npm-denied-its-installation.jsonl'), 'utf8'))![0];
        const denying: StartAgent = async (command, args, options) => {
            const finished = await agent()(command, args, options);
            const output = [
                `Error: EPERM: operation not permitted, open '${ realpathSync(options.cwd) }/notes.md'`,
                `ls: ${ options.cwd }/reports: Operation not permitted`,
                npm,
            ].join('\n');
            writeFileSync(options.stdout, `${ [
                { type: 'runStarted', data: { payloadSchema: 'acp' } },
                { type: 'sessionUpdate', data: { update: { sessionUpdate: 'tool_call', toolCallId: '1', kind: 'execute', rawInput: { command: 'npm test' } } } },
                { type: 'sessionUpdate', data: { update: { sessionUpdate: 'tool_call_update', toolCallId: '1', status: 'completed', rawOutput: output } } },
            ].map(event => JSON.stringify(event)).join('\n') }\n`);
            return finished;
        };

        // the work directory reached through a link, as the system's temporary directory is on macOS
        symlinkSync(root, `${ root }-linked`);
        work = join(`${ root }-linked`, 'work');
        const performed = await perform(denying).finally(() => rmSync(`${ root }-linked`));

        expect(realpathSync(join(root, 'work'))).not.toBe(work);
        expect(JSON.parse(readFileSync(new ResultsDirectory(out, nodeFilesystem()).run('aaaa0001').shell, 'utf8')).sandboxDenials.map(({ line }: { line: string }) => line)).toEqual(performed.sandboxDenials.map(String));
        expect(performed.testCommands).toEqual([ 'npm test' ]);
        expect(performed.sandboxDenials.map(String)).toEqual([
            npm,
        ]);
    });

    it("saves the run's diff, and what its agent did, even when its TMPDIR can't be removed", async () => {
        const runs = runsWith(agent(), { remove: path => {
            if (path === join(root, 'tmp', 'aaaa0001')) {
                throw new Error('ENOTEMPTY: directory not empty');
            }
            nodeFilesystem().remove(path);
        } });
        const read = specs();
        const found = read.cases.get('greet-a-visitor')!;

        const performed = await runs.perform(planned(), found, read.projects.get(found.definition.project)!, runs.prepared(prepared), server);

        expect(performed.exitCode).toBe(0);
        expect(existsSync(new ResultsDirectory(out, nodeFilesystem()).run('aaaa0001').diff)).toBe(true);
    });

    it("leaves the project with the files its case's done patterns look in, as the run left them, and with none for a case that has no done patterns", async () => {
        const copy = join(root, 'specs');
        cpSync(FIXTURE, copy, { recursive: true });
        const file = join(copy, 'cases', 'greet-a-visitor', 'case.json');
        const definition = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
        delete definition.noDoneChecks;
        definition.done = [ { description: 'a greeting is made', in: [ 'src/greeting.ts' ], expect: 'some', text: 'Hello' } ];
        writeFileSync(file, JSON.stringify(definition));
        const read = Specs.read(copy, () => '');
        const found = read.cases.get('greet-a-visitor')!;

        const performed = await runsWith(agent()).perform(planned(), found, read.projects.get(found.definition.project)!, runsWith(agent()).prepared(prepared), server);
        const without = await perform(agent());

        expect(performed.change.after.map(({ path, addedLines }) => `${ path } ${ [ ...addedLines ].join(',') }`)).toEqual([ 'src/greeting.ts 1' ]);
        expect(without.change.after).toEqual([]);
    });

    it('starts each run from the prepared project afresh, whatever an earlier run of the same ID left behind', async () => {
        await perform(agent());
        await perform(agent());

        expect(started[1].found.manifest).toContain('GREETINGS_API=http://127.0.0.1:4170/v4/ mocha');
        expect(started[1].found.farewell).toBe(false);
    });
});

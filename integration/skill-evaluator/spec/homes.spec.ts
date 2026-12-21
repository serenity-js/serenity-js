import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ToolDirectories } from '../src/agent-tools.ts';
import { ALLOWED_HOSTS } from '../src/agents/agent.ts';
import { credentialProblems, otherProblems, prepareAgentHomes } from '../src/agents/index.ts';
import { RunEnvironment } from '../src/run-environment.ts';

describe('prepareAgentHomes', () => {

    // the ID the harness gives a planned run, which names the run's directory in <work>/homes
    const runId = '3f9c2a1e';
    // Node.js, installed in the user's home directory, which a run's shell commands are to be able to read
    const tools = ToolDirectories.of([ '/home/user/.nvm/versions/node/v24.11.0', '/home/user/.local/state/fnm_multishells/1/bin' ], '/home/user');
    let homes: string;

    beforeEach(() => {
        homes = mkdtempSync(join(tmpdir(), 'skill-evaluator-homes-'));
    });
    afterEach(() => rmSync(homes, { recursive: true, force: true }));

    // the run's own HOME, TMPDIR and npm's cache, as they're spelled and as they resolve, since the system's temporary
    // directory, on macOS, is reached through a link, as /var is to /private/var
    const writable = () => {
        const given = [ join(homes, runId, 'home'), join(homes, 'tmp', runId), join(homes, 'npm-cache') ];
        return [ ...new Set([ ...given, ...given.map(directory => realpathSync(directory)) ]) ];
    };
    // the run's own commands, such as its mktemp, outside its HOME, which its commands read, but don't write
    const commands = () => [ ...new Set([ join(homes, runId, 'bin'), realpathSync(join(homes, runId, 'bin')) ]) ];

    it("gives the run a Kiro home, a Copilot home and a HOME of its own, instead of the user's, and keeps Copilot from updating itself", () => {
        const env = prepareAgentHomes(join(homes, runId), join(homes, 'npm-cache'), tools, join(homes, 'tmp', runId));

        expect(env).toEqual({
            HOME: join(homes, runId, 'home'),
            TMPDIR: join(homes, 'tmp', runId),
            // zsh names the files of its here-documents and =(…) process substitutions with this prefix, /tmp/zsh unless it's set
            TMPPREFIX: join(homes, 'tmp', runId, 'zsh'),
            KIRO_HOME: join(homes, runId, 'kiro'),
            COPILOT_HOME: join(homes, runId, 'copilot'),
            COPILOT_AUTO_UPDATE: 'false',
            npm_config_cache: join(homes, 'npm-cache'),
        });
        expect(readdirSync(env.COPILOT_HOME)).toEqual([ 'settings.json' ]);
        expect(readdirSync(env.HOME)).toEqual([]);
        expect(readdirSync(env.TMPDIR)).toEqual([]);
    });

    describe("gives the run's shell commands a mktemp that makes its files in the run's TMPDIR", () => {

        // macOS's mktemp makes them in the user's temporary directory, as confstr's _CS_DARWIN_USER_TEMP_DIR names it,
        // whatever TMPDIR says, which the agents' sandboxes refuse, as a recorded run's mktemp -d was:
        // "mktemp: mkdtemp failed on /var/folders/…/T/tmp.6wWH7lY1qZ: Operation not permitted"
        let project: string;
        /** What `script` prints, run by sh in the run's working copy, `project`, with the environment its agent gets */
        const printed = (script: string) => {
            const env = prepareAgentHomes(join(homes, runId), join(homes, 'npm-cache'), tools, join(homes, 'tmp', runId));
            const done = spawnSync('/bin/sh', [ '-c', script ], { cwd: project, env: RunEnvironment.of(project, {}).forAgent('kiro', env, { PATH: '/usr/bin:/bin' }, tools), encoding: 'utf8' });
            expect(done.stderr).toBe('');
            return { path: realpathSync(resolve(project, done.stdout.trim())), env };
        };
        const temporary = () => realpathSync(join(homes, 'tmp', runId));

        beforeEach(() => {
            project = join(homes, 'project');
            mkdirSync(project);
        });

        it.each([
            [ 'mktemp -d', 'a directory, as the recorded run made one' ],
            [ 'mktemp', 'a file' ],
            [ 'mktemp -d -t name.XXXXXX', 'one with a prefix' ],
            [ 'mktemp -d "$TMPDIR/name.XXXXXX"', 'one with a template in TMPDIR, as Copilot is told to make one' ],
            [ 'mktemp --directory', 'a directory, by the long option' ],
            [ 'mktemp --quiet --directory', 'quietly' ],
        ])('%s: %s', script => {
            expect(dirname(printed(script).path)).toBe(temporary());
        });

        it("makes a relative template in the working directory, and a directory -p names in it, as the system's mktemp does", () => {
            expect(dirname(printed('mktemp work.XXXXXX').path)).toBe(realpathSync(project));
            mkdirSync(join(project, 'scratch'));
            expect(dirname(printed('mktemp -d -p scratch').path)).toBe(realpathSync(join(project, 'scratch')));
        });

        it('takes what follows -- as a template, whatever it says', () => {
            // a template with X's, which BSD and GNU mktemp both take; GNU refuses one without
            const { path } = printed('mktemp -q -- --dirXXXXXX');

            expect(dirname(path)).toBe(realpathSync(project));
            expect(basename(path)).toMatch(/^--dir.{6}$/);
            expect(basename(path)).not.toBe('--dirXXXXXX');
        });

        it("replaces whatever an earlier run with its ID left with the run's own commands", () => {
            printed('mktemp -d');
            writeFileSync(join(homes, runId, 'bin', 'node'), '');

            printed('mktemp -d');
            expect(readdirSync(join(homes, runId, 'bin'))).toEqual([ 'mktemp' ]);
        });

        it('makes its files in a TMPDIR whose path has a space in it', () => {
            const spaced = join(homes, 'with space', runId);
            const env = prepareAgentHomes(join(homes, runId), join(homes, 'npm-cache'), tools, spaced);
            const done = spawnSync('/bin/sh', [ '-c', 'mktemp -d' ], { cwd: project, env: RunEnvironment.of(project, {}).forAgent('kiro', env, { PATH: '/usr/bin:/bin' }, tools), encoding: 'utf8' });

            expect(dirname(realpathSync(done.stdout.trim()))).toBe(realpathSync(spaced));
        });

        it("is the first on the agent's PATH, outside the run's HOME, where the sandboxes let its commands read it, but not write", () => {
            const { env } = printed('mktemp -d');
            const commands = join(homes, runId, 'bin');

            expect(RunEnvironment.of(project, {}).forAgent('copilot', env, { PATH: '/usr/bin:/bin' }, tools).PATH).toBe(`${ commands }:/usr/bin:/bin`);
            const permissions = readFileSync(join(env.KIRO_HOME, 'settings', 'permissions.yaml'), 'utf8');
            expect(permissions).toContain(JSON.stringify(`${ realpathSync(commands) }/**`));
            const { filesystem } = JSON.parse(readFileSync(join(env.COPILOT_HOME, 'settings.json'), 'utf8')).sandbox.userPolicy;
            expect(filesystem.readonlyPaths).toContain(realpathSync(commands));
            // nothing the commands write is the run's commands, or a directory they're in, however it's spelled
            const kiroWrites = [ ...permissions.split('capability: fs_write')[1].matchAll(/"([^"]+)\/\*\*"/g) ].map(([ , directory ]) => directory);
            for (const written of [ ...kiroWrites, ...filesystem.readwritePaths ]) {
                for (const spelling of [ commands, realpathSync(commands) ]) {
                    expect(spelling === written || spelling.startsWith(`${ written }/`), `${ written } holds ${ spelling }`).toBe(false);
                }
            }
            expect(kiroWrites).not.toEqual([]);
            expect(filesystem.readwritePaths).not.toEqual([]);
        });
    });

    it("empties the run's TMPDIR, whatever an earlier run with its ID left in it", () => {
        const { TMPDIR } = prepareAgentHomes(join(homes, runId), join(homes, 'npm-cache'), tools, join(homes, 'tmp', runId));
        writeFileSync(join(TMPDIR, 'mock.js'), '');

        expect(readdirSync(prepareAgentHomes(join(homes, runId), join(homes, 'npm-cache'), tools, join(homes, 'tmp', runId)).TMPDIR)).toEqual([]);
    });

    it("keeps npm's cache, which every run shares, so each run doesn't download every package again, while each HOME starts empty", () => {
        const first = prepareAgentHomes(join(homes, runId), join(homes, 'npm-cache'), tools, join(homes, 'tmp', runId));
        writeFileSync(join(first.npm_config_cache, 'index'), '');
        writeFileSync(join(first.HOME, '.npmrc'), '');
        const again = prepareAgentHomes(join(homes, runId), join(homes, 'npm-cache'), tools, join(homes, 'tmp', runId));

        expect(readdirSync(again.npm_config_cache)).toEqual([ 'index' ]);
        expect(readdirSync(again.HOME)).toEqual([]);
    });

    it("turns on Kiro's sandbox, with the common development services reachable, and the filesystem closed but for what the rules allow", () => {
        const { KIRO_HOME } = prepareAgentHomes(join(homes, runId), join(homes, 'npm-cache'), tools, join(homes, 'tmp', runId));

        expect(JSON.parse(readFileSync(join(KIRO_HOME, 'settings', 'sandbox.json'), 'utf8'))).toEqual({
            enabled: true,
            networkAccess: 'COMMON_DEPENDENCIES',
            fsMode: 'block',
        });
    });

    it("lets Kiro's sandboxed commands reach the local API server, and not the public APIs it stands in for, read the tools they run and the run's own commands, and write only in the run's own HOME, TMPDIR and npm's cache", () => {
        const { KIRO_HOME } = prepareAgentHomes(join(homes, runId), join(homes, 'npm-cache'), tools, join(homes, 'tmp', runId));

        expect(ALLOWED_HOSTS).toEqual([ '127.0.0.1', 'localhost' ]);
        expect(readFileSync(join(KIRO_HOME, 'settings', 'permissions.yaml'), 'utf8')).toBe([
            'rules:',
            '  - capability: sandbox_network',
            "    match: ['127.0.0.1', 'localhost']",
            '    effect: allow',
            '  - capability: fs_read',
            `    match: ["/home/user/.nvm/versions/node/v24.11.0/**", "/home/user/.local/state/fnm_multishells/1/bin/**", ${ commands().map(directory => JSON.stringify(`${ directory }/**`)).join(', ') }]`,
            '    effect: allow',
            // the run's own HOME, TMPDIR and npm's cache, where its commands write, instead of /tmp, which stays closed
            '  - capability: fs_read',
            `    match: [${ writable().map(directory => JSON.stringify(`${ directory }/**`)).join(', ') }]`,
            '    effect: allow',
            '  - capability: fs_write',
            `    match: [${ writable().map(directory => JSON.stringify(`${ directory }/**`)).join(', ') }]`,
            '    effect: allow',
            '',
        ].join('\n'));
    });

    it("lets Kiro's sandboxed commands read only the run's own commands, besides what they write, when no tool was found", () => {
        const { KIRO_HOME } = prepareAgentHomes(join(homes, runId), join(homes, 'npm-cache'), ToolDirectories.of([], '/home/user'), join(homes, 'tmp', runId));

        expect(readFileSync(join(KIRO_HOME, 'settings', 'permissions.yaml'), 'utf8')).not.toContain('nvm');
        expect(readFileSync(join(KIRO_HOME, 'settings', 'permissions.yaml'), 'utf8')).toContain(`    match: [${ commands().map(directory => JSON.stringify(`${ directory }/**`)).join(', ') }]`);
    });

    it("turns on Copilot's sandbox, without bypass or the user's credentials, lets it reach only the local API server and the npm registry, and read the tools its shell commands run", () => {
        const { COPILOT_HOME } = prepareAgentHomes(join(homes, runId), join(homes, 'npm-cache'), tools, join(homes, 'tmp', runId));

        expect(JSON.parse(readFileSync(join(COPILOT_HOME, 'settings.json'), 'utf8'))).toEqual({
            sandbox: {
                enabled: true,
                allowBypass: false,
                auth: { git: false, gh: false },
                userPolicy: {
                    network: {
                        allowOutbound: true,
                        allowLocalNetwork: true,
                        allowedHosts: [ '127.0.0.1', 'localhost', 'registry.npmjs.org' ],
                    },
                    // the tools the shell commands run, which Copilot's sandbox grants only as far as PATH names them
                    filesystem: {
                        readonlyPaths: [ '/home/user/.nvm/versions/node/v24.11.0', '/home/user/.local/state/fnm_multishells/1/bin', ...commands() ],
                        // the run's own HOME, TMPDIR and npm's cache
                        readwritePaths: writable(),
                    },
                },
            },
        });
    });

    it("gives Copilot's sandboxed commands only the run's own commands to read when no tool was found, and the run's own paths to write", () => {
        const { COPILOT_HOME } = prepareAgentHomes(join(homes, runId), join(homes, 'npm-cache'), ToolDirectories.of([], '/home/user'), join(homes, 'tmp', runId));

        expect(JSON.parse(readFileSync(join(COPILOT_HOME, 'settings.json'), 'utf8')).sandbox.userPolicy.filesystem)
            .toEqual({ readonlyPaths: commands(), readwritePaths: writable() });
    });
});

describe('credentialProblems', () => {

    it('needs KIRO_API_KEY for Kiro, which runs headless with empty homes', () => {
        expect(credentialProblems([ 'kiro' ], {})).toEqual([
            'Kiro needs KIRO_API_KEY: each run has its own KIRO_HOME, without your login',
        ]);
        expect(credentialProblems([ 'kiro' ], { KIRO_API_KEY: 'key' })).toEqual([]);
    });

    it("needs COPILOT_GITHUB_TOKEN for Copilot, and refuses GH_TOKEN alone, which the runs don't pass on", () => {
        const problem = 'Copilot needs COPILOT_GITHUB_TOKEN, with a token that can use Copilot: each run has its own COPILOT_HOME and HOME, without your login, and gets no GH_TOKEN';

        expect(credentialProblems([ 'copilot' ], {})).toEqual([ problem ]);
        expect(credentialProblems([ 'copilot' ], { GH_TOKEN: 'gho_1' })).toEqual([ problem ]);
        expect(credentialProblems([ 'copilot' ], { COPILOT_GITHUB_TOKEN: 'github_pat_1' })).toEqual([]);
    });

    it('only checks the agents the runs use', () => {
        expect(credentialProblems([ 'kiro' ], { KIRO_API_KEY: 'key' })).toEqual([]);
    });
});

describe('otherProblems', () => {

    let home: string;

    beforeEach(() => {
        home = mkdtempSync(join(tmpdir(), 'skill-evaluator-home-'));
    });
    afterEach(() => rmSync(home, { recursive: true, force: true }));

    it('refuses to run Copilot while ~/.agents/skills exists, since Copilot reads personal skills from it, outside COPILOT_HOME', () => {
        mkdirSync(join(home, '.agents', 'skills'), { recursive: true });

        expect(otherProblems([ 'copilot' ], home)).toEqual([
            `Copilot reads personal skills from ${ join(home, '.agents', 'skills') }, which COPILOT_HOME doesn't cover: move it aside for the evaluation`,
        ]);
    });

    it("lets Copilot run when there's no ~/.agents/skills, and doesn't check it for Kiro alone", () => {
        expect(otherProblems([ 'copilot' ], home)).toEqual([]);
        mkdirSync(join(home, '.agents', 'skills'), { recursive: true });
        expect(otherProblems([ 'kiro' ], home)).toEqual([]);
        expect(existsSync(join(home, '.agents', 'skills'))).toBe(true);
    });
});

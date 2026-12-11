import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ToolDirectories } from '../src/agent-tools.ts';
import { ALLOWED_HOSTS } from '../src/agents/agent.ts';
import { credentialProblems, otherProblems, prepareAgentHomes } from '../src/agents/index.ts';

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

    it("lets Kiro's sandboxed commands reach the local API server, and not the public APIs it stands in for, read the tools they run, and write only in the run's own HOME, TMPDIR and npm's cache", () => {
        const { KIRO_HOME } = prepareAgentHomes(join(homes, runId), join(homes, 'npm-cache'), tools, join(homes, 'tmp', runId));

        expect(ALLOWED_HOSTS).toEqual([ '127.0.0.1', 'localhost' ]);
        expect(readFileSync(join(KIRO_HOME, 'settings', 'permissions.yaml'), 'utf8')).toBe([
            'rules:',
            '  - capability: sandbox_network',
            "    match: ['127.0.0.1', 'localhost']",
            '    effect: allow',
            '  - capability: fs_read',
            '    match: ["/home/user/.nvm/versions/node/v24.11.0/**", "/home/user/.local/state/fnm_multishells/1/bin/**"]',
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

    it("gives Kiro's sandboxed commands no rule to read tools with when no tool was found", () => {
        const { KIRO_HOME } = prepareAgentHomes(join(homes, runId), join(homes, 'npm-cache'), ToolDirectories.of([], '/home/user'), join(homes, 'tmp', runId));

        expect(readFileSync(join(KIRO_HOME, 'settings', 'permissions.yaml'), 'utf8')).not.toContain('nvm');
        expect(readFileSync(join(KIRO_HOME, 'settings', 'permissions.yaml'), 'utf8').match(/fs_read/g)).toHaveLength(1);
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
                        readonlyPaths: [ '/home/user/.nvm/versions/node/v24.11.0', '/home/user/.local/state/fnm_multishells/1/bin' ],
                        // the run's own HOME, TMPDIR and npm's cache
                        readwritePaths: writable(),
                    },
                },
            },
        });
    });

    it("gives Copilot's sandboxed commands no paths to read when no tool was found, but the run's own to write", () => {
        const { COPILOT_HOME } = prepareAgentHomes(join(homes, runId), join(homes, 'npm-cache'), ToolDirectories.of([], '/home/user'), join(homes, 'tmp', runId));

        expect(JSON.parse(readFileSync(join(COPILOT_HOME, 'settings.json'), 'utf8')).sandbox.userPolicy.filesystem)
            .toEqual({ readwritePaths: writable() });
    });

    it('starts each run from empty homes, whatever an earlier attempt left there', () => {
        const { COPILOT_HOME } = prepareAgentHomes(join(homes, runId), join(homes, 'npm-cache'), tools, join(homes, 'tmp', runId));
        mkdirSync(join(COPILOT_HOME, 'skills'));
        const again = prepareAgentHomes(join(homes, runId), join(homes, 'npm-cache'), tools, join(homes, 'tmp', runId));

        expect(readdirSync(again.COPILOT_HOME)).toEqual([ 'settings.json' ]);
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

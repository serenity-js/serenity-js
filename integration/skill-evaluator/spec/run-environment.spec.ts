import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { ToolDirectories } from '../src/agent-tools.ts';
import { basicsOf, isReservedVariable, networkOf, RunEnvironment, toolsOf } from '../src/run-environment.ts';
import { sandboxPathsOf } from '../src/sandbox.ts';
import { Specs } from '../src/specs.ts';

const FIXTURE_SPECS = join(import.meta.dirname, 'fixtures', 'specs');

describe("a run's environment", () => {

    const env = {
        PATH: '/usr/bin:/bin', HOME: '/home/user', USER: 'user', LANG: 'en_GB.UTF-8', LC_ALL: 'en_GB.UTF-8', LC_CTYPE: 'UTF-8',
        TERM: 'xterm-256color', TMPDIR: '/var/folders/x/T/', SHELL: '/bin/zsh',
        KIRO_API_KEY: 'kiro-key', COPILOT_GITHUB_TOKEN: 'github_pat_1', GH_TOKEN: 'gho_1',
        AWS_SECRET_ACCESS_KEY: 'aws-secret', NPM_TOKEN: 'npm-token', CLAUDE_CODE_OAUTH_TOKEN: 'claude-token',
    };
    const homes = {
        HOME: '/work/homes/x/home', TMPDIR: '/work/homes/x/tmp', TMPPREFIX: '/work/homes/x/tmp/zsh', KIRO_HOME: '/work/homes/x/kiro', COPILOT_HOME: '/work/homes/x/copilot', COPILOT_AUTO_UPDATE: 'false' as const,
        npm_config_cache: '/work/npm-cache',
    };
    const basics = {
        PATH: '/usr/bin:/bin', HOME: '/home/user', USER: 'user', LANG: 'en_GB.UTF-8', LC_ALL: 'en_GB.UTF-8', LC_CTYPE: 'UTF-8',
        TERM: 'xterm-256color', TMPDIR: '/var/folders/x/T/', SHELL: '/bin/zsh',
    };

    // the tools the agents' shell commands run, none of them in the user's home directory
    const tools = ToolDirectories.of([], '/home/user');
    const local = { NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost' };
    const directory = '/work/runs/3f9c2a1e';
    // the directories a project's code reads and writes, as its project.json names them, such as the calculation jobs'
    const directories = { JOBS_DIR: 'jobs', RESULTS_DIR: 'job-results' };
    const results = { JOBS_DIR: '/work/runs/3f9c2a1e/jobs', RESULTS_DIR: '/work/runs/3f9c2a1e/job-results' };

    it("gives a Kiro run the basics, its homes, Kiro's credential, and no proxy for the local API server, and nothing of Copilot's or anyone else's", () => {
        expect(RunEnvironment.of(directory, directories).forAgent('kiro', homes, env, tools)).toEqual({ ...basics, ...homes, ...local, ...results, KIRO_API_KEY: 'kiro-key' });
    });

    it("gives a Copilot run the basics, its homes and COPILOT_GITHUB_TOKEN, and nothing of Kiro's or anyone else's", () => {
        expect(RunEnvironment.of(directory, directories).forAgent('copilot', homes, env, tools)).toEqual({ ...basics, ...homes, ...local, ...results, COPILOT_GITHUB_TOKEN: 'github_pat_1' });
    });

    it("gives neither agent a HOME outside <work>, or GH_TOKEN, even when COPILOT_GITHUB_TOKEN isn't set", () => {
        for (const agent of [ 'kiro', 'copilot' ] as const) {
            for (const user of [ env, { ...env, COPILOT_GITHUB_TOKEN: undefined } ]) {
                const run = RunEnvironment.of(directory, directories).forAgent(agent, homes, user, tools);

                expect(run.HOME).toBe('/work/homes/x/home');
                expect(run.npm_config_cache).toBe('/work/npm-cache');
                expect(Object.keys(run)).not.toContain('GH_TOKEN');
                expect(Object.values(run).filter(value => value.startsWith('/home/user'))).toEqual([]);
            }
        }
        expect(Object.keys(RunEnvironment.of(directory, directories).forAgent('copilot', homes, { ...env, COPILOT_GITHUB_TOKEN: undefined }, tools))).not.toContain('COPILOT_GITHUB_TOKEN');
    });

    it("gives the harness's tsc and npm test the basics and the project's directories, each in the run's directory, without any credentials", () => {
        expect(RunEnvironment.of(directory, directories).forChecks(env)).toEqual({ ...basics, ...local, ...results });
    });

    it("gives the agent the directories the fixture project's project.json names, and none it doesn't", () => {
        const greeter = Specs.read(FIXTURE_SPECS, () => '').projects.get('greeter')!;
        const run = RunEnvironment.of(directory, greeter.definition.directories ?? {}).forAgent('kiro', homes, env, tools);

        expect(run.VISITORS_DIR).toBe(join(directory, 'visitors'));
        expect(Object.keys(run)).not.toContain('JOBS_DIR');
        expect(Object.keys(run)).not.toContain('RESULTS_DIR');
    });

    it('gives the agent and the checks the same project directories, so the code the agent tried is the code that is scored', () => {
        const visitors = { VISITORS_DIR: 'visitors', GUESTS_DIR: 'data/guests' };
        const entriesOf = (environment: Record<string, string>) => Object.entries(environment).filter(([ name ]) => name in visitors).sort();

        expect(entriesOf(RunEnvironment.of(directory, visitors).forAgent('copilot', homes, env, tools)))
            .toEqual(entriesOf(RunEnvironment.of(directory, visitors).forChecks(env)));
        expect(entriesOf(RunEnvironment.of(directory, visitors).forChecks(env))).toEqual([ [ 'GUESTS_DIR', join(directory, 'data/guests') ], [ 'VISITORS_DIR', join(directory, 'visitors') ] ]);
    });

    it("refuses to give the agent a directory named as a variable the agent's homes or credentials are", () => {
        for (const variable of [ 'HOME', 'KIRO_HOME', 'COPILOT_HOME', 'COPILOT_AUTO_UPDATE', 'KIRO_API_KEY', 'COPILOT_GITHUB_TOKEN', 'npm_config_cache' ]) {
            expect(() => RunEnvironment.of(directory, { [variable]: 'elsewhere' }).forAgent('kiro', homes, env, tools), variable)
                .toThrow(`a project's directories can't be named ${ variable }`);
        }
    });

    it("gives them the directories a specs directory's project names, each in the run's directory, and none to a project that names none", () => {
        expect(RunEnvironment.of(directory, { VISITORS_DIR: 'visitors' }).forChecks(env)).toEqual({ ...basics, ...local, VISITORS_DIR: join(directory, 'visitors') });
        expect(RunEnvironment.of(directory, {}).forChecks(env)).toEqual({ ...basics, ...local });
    });

    it('refuses a directory named as a variable the checks or their sandbox rely on, rather than let it replace one', () => {
        for (const variable of [ 'HOME', 'PATH', 'TMPDIR', 'npm_config_cache', 'npm_config_prefix', 'LC_ALL', 'NO_PROXY', 'no_proxy', 'USER', 'SHELL' ]) {
            expect(() => RunEnvironment.of(directory, { [variable]: 'home' }).forChecks(env), variable)
                .toThrow(`a project's directories can't be named ${ variable }, which the harness, its checks or the agents rely on`);
        }
    });

    describe('refuses a directory named as a variable that changes how a program loads code, which the agent and the checks start', () => {

        it.each([
            [ 'NODE_OPTIONS',            [ 'NODE_OPTIONS' ] ],
            [ 'NODE_PATH',               [ 'NODE_PATH' ] ],
            [ 'BASH_ENV',                [ 'BASH_ENV', 'ENV', 'ZDOTDIR' ] ],
            [ 'DYLD_*',                  [ 'DYLD_INSERT_LIBRARIES', 'DYLD_LIBRARY_PATH', 'DYLD_FALLBACK_LIBRARY_PATH' ] ],
            [ 'LD_*',                    [ 'LD_PRELOAD', 'LD_LIBRARY_PATH' ] ],
            [ 'GIT_*',                   [ 'GIT_DIR', 'GIT_SSH_COMMAND', 'GIT_CONFIG_GLOBAL', 'GIT_EXEC_PATH' ] ],
            [ 'the network settings',    [ 'HTTPS_PROXY', 'http_proxy', 'NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE', 'SSL_CERT_DIR' ] ],
        ])('%s', (_pattern, variables) => {
            for (const variable of variables) {
                expect(isReservedVariable(variable), variable).toBe(true);
                expect(() => RunEnvironment.of(directory, { [variable]: 'elsewhere' }), variable)
                    .toThrow(`a project's directories can't be named ${ variable }, which the harness, its checks or the agents rely on`);
            }
        });

        it('still lets a project name its own directories', () => {
            for (const variable of [ 'VISITORS_DIR', 'LDAP_DIR', 'DYLDS_DIR', 'GITHUB_DIR', 'NODE_DATA_DIR' ]) {
                expect(isReservedVariable(variable), variable).toBe(false);
            }
        });
    });

    describe('the network settings, which only the commands that prepare a project need', () => {

        const network = {
            HTTP_PROXY: 'http://proxy.example:3128', HTTPS_PROXY: 'http://proxy.example:3128', http_proxy: 'http://proxy.example:3128', https_proxy: 'http://proxy.example:3128',
            NO_PROXY: 'registry.example', no_proxy: 'registry.example', NODE_EXTRA_CA_CERTS: '/etc/ca.pem', SSL_CERT_FILE: '/etc/ca.pem', SSL_CERT_DIR: '/etc/certs',
            NODE_USE_ENV_PROXY: '1',
        };

        it("are the host's proxies, whether Node.js uses them, and the certificate authorities it trusts, and none of its credentials", () => {
            expect(networkOf({ ...env, ...network })).toEqual(network);
            expect(networkOf(env)).toEqual({});
        });

        it("are no run's, check's or agent's, which reach only the local API server", () => {
            expect(RunEnvironment.of(directory, {}).forChecks({ ...env, ...network })).not.toHaveProperty('HTTPS_PROXY');
            expect(RunEnvironment.of(directory, {}).forAgent('kiro', homes, { ...env, ...network }, tools)).not.toHaveProperty('NODE_EXTRA_CA_CERTS');
        });
    });

    describe('the directory corepack keeps pnpm in, which only the commands that prepare a project need', () => {

        const withCorepack = { ...env, COREPACK_HOME: '/Users/someone/.cache/node/corepack' };

        it("is the host's for the commands that prepare a project, and no run's, check's or agent's", () => {
            expect(toolsOf(withCorepack)).toEqual({ COREPACK_HOME: '/Users/someone/.cache/node/corepack' });
            expect(toolsOf(env)).toEqual({});
            expect(basicsOf(withCorepack)).not.toHaveProperty('COREPACK_HOME');
            expect(RunEnvironment.of(directory, {}).forChecks(withCorepack)).not.toHaveProperty('COREPACK_HOME');
            expect(RunEnvironment.of(directory, {}).forAgent('kiro', homes, withCorepack, tools)).not.toHaveProperty('COREPACK_HOME');
        });

        it('is not a name a project can give a directory, since the commands that prepare it would then start pnpm from it', () => {
            expect(() => RunEnvironment.of(directory, { COREPACK_HOME: 'corepack' })).toThrow("a project's directories can't be named COREPACK_HOME");
        });
    });

    it("protects the host's home in the checks' sandbox, and lets them read the npm cache in it, whatever their environment holds", () => {
        const host = { ...env, HOME: '/Users/someone', TMPDIR: '/var/host-tmp', npm_config_cache: '/elsewhere/.npm' };

        const run = RunEnvironment.of(directory, { VISITORS_DIR: 'visitors' });
        const [ environment, paths ] = [ run.forChecks(host), run.sandboxPaths(host) ];

        expect(environment).toEqual(RunEnvironment.of(directory, { VISITORS_DIR: 'visitors' }).forChecks(host));
        expect(paths).toEqual(sandboxPathsOf({ HOME: '/Users/someone', TMPDIR: '/var/host-tmp' }, directory));
        expect(paths.home).toBe('/Users/someone');
        expect(paths.readable[0]).toBe('/Users/someone/.npm');
    });

    it("opens, in the checks' sandbox, the real path the harness recorded of the run's directory, when it's given one, as it is", () => {
        const run = RunEnvironment.of('/work/runs/x', {});

        expect(run.sandboxPaths({ HOME: '/Users/someone', TMPDIR: '/var/host-tmp' }, '/private/work/runs/x').writable[0]).toBe('/private/work/runs/x');
    });

    it("gives every agent the run's own TMPDIR, not the host's, so that its shell commands write there, and not in /tmp", () => {
        for (const agent of [ 'kiro', 'copilot' ] as const) {
            expect(RunEnvironment.of(directory, directories).forAgent(agent, homes, env, tools).TMPDIR, agent).toBe('/work/homes/x/tmp');
            expect(RunEnvironment.of(directory, directories).forAgent(agent, homes, env, tools).TMPPREFIX, agent).toBe('/work/homes/x/tmp/zsh');
        }
        expect(RunEnvironment.of(directory, directories).forChecks(env).TMPDIR).toBe('/var/folders/x/T/');
    });

    it("gives every agent only the system's directories of the user's PATH, and the tools', which its sandbox lets it read", () => {
        const nvm = '/home/user/.nvm/versions/node/v24.11.0';
        const user = { ...env, PATH: `/home/user/.sdkman/candidates/java/current/bin:${ nvm }/bin:/home/user/bin:/opt/homebrew/bin:/usr/bin:/bin` };

        for (const agent of [ 'kiro', 'copilot' ] as const) {
            expect(RunEnvironment.of(directory, directories).forAgent(agent, homes, user, ToolDirectories.of([ nvm ], '/home/user')).PATH, agent)
                .toBe(`${ nvm }/bin:/usr/bin:/bin`);
        }
    });

    it("leaves out what the user's environment doesn't have", () => {
        expect(RunEnvironment.of(directory, directories).forAgent('kiro', homes, { PATH: '/bin', KIRO_API_KEY: 'k' }, tools)).toEqual({ PATH: '/bin', ...homes, ...local, ...results, KIRO_API_KEY: 'k' });
    });
});

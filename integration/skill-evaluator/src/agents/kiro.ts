// Kiro CLI, run headless: its sandbox on, with the common package registries for npm install, and the local API server.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { kiroSandboxDenials, kiroShellCalls, parseKiroStream } from '../streams.ts';
import { type AgentAdapter, ALLOWED_HOSTS } from './agent.ts';

export const kiro: AgentAdapter<'kiro'> = {
    id: 'kiro',
    executable: 'kiro-cli',
    command: (model, prompt) => ({
        command: 'kiro-cli',
        args: [ 'chat', '--v3', '--no-interactive', '--sandbox', '--trust-all-tools', '--output-format', 'stream-json', '--model', model, prompt ],
    }),
    homeVariable: 'KIRO_HOME',
    environment: {},
    prepareHome: (home, readable, writable) => {
        mkdirSync(join(home, 'settings'), { recursive: true });
        // the common package registries, for npm install, and sandbox_network rules for the local API server. fsMode is
        // pinned to "block", which Kiro uses when it's left out: shell commands read only the run's directory, the
        // system's tool folders and what an fs_read rule allows, and write only in the run's directory and TMPDIR.
        // "allow" would let them write in the user's home directory
        writeFileSync(join(home, 'settings', 'sandbox.json'), `${ JSON.stringify({ enabled: true, networkAccess: 'COMMON_DEPENDENCIES', fsMode: 'block' }, null, 2) }\n`);
        writeFileSync(join(home, 'settings', 'permissions.yaml'), [
            'rules:',
            '  - capability: sandbox_network',
            `    match: [${ ALLOWED_HOSTS.map(host => `'${ host }'`).join(', ') }]`,
            '    effect: allow',
            // the tools the shell commands run, such as node, which "block" closes when they're in the user's home,
            // and the run's own commands, such as its mktemp, which they read, but don't write
            ...readable.length === 0 ? [] : [
                '  - capability: fs_read',
                `    match: [${ readable.map(directory => JSON.stringify(`${ directory }/**`)).join(', ') }]`,
                '    effect: allow',
            ],
            // where the shell commands write: the run's own HOME, TMPDIR and npm's cache, wherever --work is
            ...[ 'fs_read', 'fs_write' ].flatMap(capability => [
                `  - capability: ${ capability }`,
                `    match: [${ writable.map(directory => JSON.stringify(`${ directory }/**`)).join(', ') }]`,
                '    effect: allow',
            ]),
            '',
        ].join('\n'));
    },
    credentials: [ 'KIRO_API_KEY' ],
    credentialOf: (env): Record<string, string> => env.KIRO_API_KEY ? { KIRO_API_KEY: env.KIRO_API_KEY } : {},
    credentialProblem: env => env.KIRO_API_KEY ? undefined : 'Kiro needs KIRO_API_KEY: each run has its own KIRO_HOME, without your login',
    otherProblems: () => [],
    parseStream: (stream, { skills }) => parseKiroStream(stream, skills),
    sandboxDenials: (stream, workingCopy) => kiroSandboxDenials(stream, workingCopy),
    shellCalls: stream => kiroShellCalls(stream),
    // Kiro reads project skills from .kiro/skills; npx skills only links into it when the project has a .kiro directory,
    // as a Kiro user's project would
    skills: { reads: [ '.kiro/skills' ], cliAgent: 'kiro-cli', directory: '.kiro/skills', needs: '.kiro', agentDirectories: [ '.kiro' ] },
};

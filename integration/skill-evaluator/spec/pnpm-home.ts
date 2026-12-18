// What the specs that run pnpm need of an environment: a HOME and a COREPACK_HOME of their own, in a temporary directory,
// so that they pass wherever pnpm can download itself, without the cache a real HOME's corepack has, which a sandbox
// may not let them read or write, and Node uses the proxies the environment names, as corepack's downloads need.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll } from 'vitest';

import { workspaceRoot } from '../src/config.ts';

const NAMES = [ 'HOME', 'COREPACK_HOME', 'NODE_USE_ENV_PROXY' ] as const;

/**
 * For the specs of the file that calls it: sets HOME, COREPACK_HOME and NODE_USE_ENV_PROXY in `process.env`, and puts
 * the pnpm of the monorepo's `packageManager` in that COREPACK_HOME once, so no spec waits for its download.
 */
export function usePnpmHome(): void {
    let directory: string;
    const before: Partial<Record<typeof NAMES[number], string | undefined>> = {};

    beforeAll(() => {
        directory = mkdtempSync(join(tmpdir(), 'skill-evaluator-pnpm-home-'));
        for (const name of NAMES) {
            before[name] = process.env[name];
        }
        Object.assign(process.env, { HOME: directory, COREPACK_HOME: join(directory, 'corepack'), NODE_USE_ENV_PROXY: '1' });
        try {
            execFileSync('pnpm', [ '--version' ], { cwd: workspaceRoot, env: process.env, encoding: 'utf8', stdio: 'pipe' });
        }
        catch (error) {
            throw new Error(`pnpm didn't start with HOME ${ directory } and COREPACK_HOME ${ process.env.COREPACK_HOME }: ${ (error as { stderr?: string }).stderr ?? (error as Error).message }`, { cause: error });
        }
    }, 120_000);

    afterAll(() => {
        for (const name of NAMES) {
            if (before[name] === undefined) {
                delete process.env[name];
            }
            else {
                process.env[name] = before[name];
            }
        }
        rmSync(directory, { recursive: true, force: true });
    });
}

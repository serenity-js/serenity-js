// The harness's configuration, config.json: each agent's model, the local API server's port and the timeouts. And the
// harness's own directory, where config.json and the local API server are.
import { join, resolve } from 'node:path';

import { z } from 'zod';

import { type Agent, AGENTS } from './agents/index.ts';
import { VERDICT_THRESHOLDS, type VerdictThresholds } from './results/schemas.ts';
import { read } from './schemas/problems.ts';

/** The harness's own directory, integration/skill-evaluator/ */
export const evalRoot = import.meta.dirname.replace(/[/\\]src$/, '');

/** The monorepo the harness is part of, whose packages it packs, as its own dependencies resolve them */
export const workspaceRoot = resolve(evalRoot, '..', '..');

export interface Config {
    models: Record<Agent, string>;
    /** The port of the local API server, on 127.0.0.1, the same for every run, so their prompts and URLs are */
    apiServer: { port: number };
    runTimeoutMinutes: number;
    testTimeoutMinutes: number;
    /** What the comparison's verdict needs to pass */
    verdict: VerdictThresholds;
}

const aString = z.string({ error: 'a string' });
const minutes = z.number({ error: 'a number of minutes, more than 0' }).gt(0, { error: 'a number of minutes, more than 0' });
const aPort = z.number({ error: 'a port, 1 to 65535' }).refine(port => Number.isInteger(port) && port >= 1 && port <= 65_535, { error: 'a port, 1 to 65535' });

// fields it doesn't take are left as they are, as a config.json from before a field was removed has them
const CONFIG = z.looseObject({
    models: z.looseObject(Object.fromEntries(AGENTS.map(agent => [ agent, aString ])) as Record<Agent, typeof aString>, { error: 'an object' }),
    apiServer: z.looseObject({ port: aPort }, { error: 'an object' }),
    runTimeoutMinutes: minutes,
    testTimeoutMinutes: minutes,
    verdict: z.looseObject(VERDICT_THRESHOLDS, { error: 'an object' }),
}, { error: 'an object' });

/** The harness's config.json, read and checked field by field */
export function loadConfig(root: string = evalRoot): Config {
    return read(CONFIG, join(root, 'config.json'));
}

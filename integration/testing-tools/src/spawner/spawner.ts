import * as childProcess from 'node:child_process';

import { DTO } from '../child-process-reporter/index.js';
import { eventFrom } from '../eventFrom.js';
import { SpawnResult } from './SpawnResult.js';

export interface SpawnerOptions extends childProcess.ForkOptions {
    execArgv?: string[];
}

export function spawner(pathToScript: string, options?: SpawnerOptions) {
    return (...args: string[]): Promise<SpawnResult> => {

        return new Promise((resolve, reject) => {
            const spawned = childProcess.fork(pathToScript, args, {
                ...options,
                execArgv: options?.execArgv ?? [],
                silent: true,
            });

            // with silent: true, the child's stdout and stderr are piped to the parent
            const { stdout, stderr } = spawned;
            if (! stdout || ! stderr) {
                spawned.kill();
                return reject(new Error(`${ pathToScript } was started without its stdout and stderr piped to this process`));
            }

            const result: Omit<SpawnResult, 'exitCode'> = {
                events: [],
                stdout: '',
                stderr: '',
            };

            spawned.on('message', (message: DTO) => {
                result.events.push(eventFrom(message.type, message.value));
            });

            stdout.on('data', buffer => {
                result.stdout += String(buffer);
            });

            stderr.on('data', buffer => {
                result.stderr += String(buffer);
            });

            spawned.on('close', exitCode => {
                resolve({ ...result, exitCode });
            });
        });
    };
}

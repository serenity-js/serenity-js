import * as childProcess from 'node:child_process';
import * as fs from 'node:fs';
import path from 'node:path';

import { spawner, SpawnResult } from '@integration/testing-tools';

const moduleRoot = path.resolve(__dirname, '..');

/**
 * Directory the examples write the Serenity/JS JSON reports and artifacts to
 */
export const reportsDirectory = path.resolve(moduleRoot, 'target/site/serenity');

/**
 * Directory the Serenity BDD CLI writes the HTML report to
 */
export const htmlReportDirectory = path.resolve(moduleRoot, 'target/site/serenity-bdd');

const examplesDirectory = path.resolve(moduleRoot, 'examples');

const mochaExecutable = path.resolve(
    require.resolve('mocha/package.json'),
    '..',
    'bin',
    'mocha.js',
);

const serenityBDDExecutable = path.resolve(
    require.resolve('@serenity-js/serenity-bdd/package.json'),
    '..',
    'bin',
    'serenity-bdd',
);

/**
 * Runs the example scenarios with Mocha, with SerenityBDDReporter
 * writing Serenity BDD JSON reports to `reportsDirectory`.
 * Some of the examples fail on purpose, so Mocha is expected to exit with a non-zero code.
 */
export function runExamples(): Promise<SpawnResult> {
    fs.rmSync(reportsDirectory, { recursive: true, force: true });

    return spawner(mochaExecutable, {
        cwd: moduleRoot,
        env: {
            ...process.env,
            SERENITY_REPORT_DIR: reportsDirectory,
            SERENITY_SPEC_DIR:   examplesDirectory,
        },
    })(
        '--no-config',
        `--reporter=${ path.resolve(moduleRoot, '../../packages/mocha') }`,
        `--reporter-options=specDirectory=examples`,
        `--require=${ path.resolve(examplesDirectory, 'setup.js') }`,
        'examples/**/*.spec.js',
    );
}

export interface CommandResult {
    exitCode: number;
    stdout: string;
    stderr: string;
}

/**
 * Runs `serenity-bdd run`, which invokes the Serenity BDD CLI jar
 * stored in the cache directory of the `@serenity-js/serenity-bdd` package by its compile step.
 * That's where the command looks for the jar by default.
 */
export function runSerenityBDD(): Promise<CommandResult> {
    fs.rmSync(htmlReportDirectory, { recursive: true, force: true });

    return new Promise(resolve => {
        childProcess.execFile(
            process.execPath,
            [
                serenityBDDExecutable, 'run',
                '--source', path.relative(moduleRoot, reportsDirectory),
                '--destination', path.relative(moduleRoot, htmlReportDirectory),
                '--features', examplesDirectory,
                '--project', 'Serenity BDD integration',
            ],
            { cwd: moduleRoot, encoding: 'utf8', timeout: 60_000, maxBuffer: 16 * 1024 * 1024 },
            (error, stdout, stderr) => resolve({
                exitCode: error ? (typeof error.code === 'number' ? error.code : 1) : 0,
                stdout,
                stderr,
            }),
        );
    });
}

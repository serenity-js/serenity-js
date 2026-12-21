// A results directory: the runs of one condition, in the results format of schemas.ts. The only code that knows its
// layout. Every file is read through its schema, so a wrong field is reported with its path and the file, and every
// JSON file is written as the harness writes them all.
import { join } from 'node:path';

import type { z } from 'zod';

import { type Filesystem, writeJsonTo } from '../filesystem.ts';
import { parseJson, validated } from '../schemas/problems.ts';
import { isSafeName } from '../working-copy-paths.ts';
import { Conditions, Plan, type PlannedRun, RunRecord, ShellRecord } from './schemas.ts';
import type { Summary } from './summary.ts';

/** The files of one run, in `runs/<id>/` */
export interface ResultFiles {
    readonly directory: string;
    readonly result: string;
    readonly stream: string;
    readonly agentLog: string;
    readonly diff: string;
    readonly reply: string;
    readonly tscLog: string;
    readonly testLog: string;
    /** The log of npm test run again against the case's wrong answers, which only a case that has some, and a run whose tests passed, has */
    readonly testWrongLog: string;
    /** The shell calls that ran the project's tests, and what the agent's sandbox refused its shell commands */
    readonly shell: string;
}

export type ResultsFilesystem = Pick<Filesystem, 'readFile' | 'writeFile' | 'exists'>;

export class ResultsDirectory {

    /** The name of the file that makes a directory a results directory */
    static readonly planFile = 'plan.json';

    readonly directory: string;
    private readonly filesystem: ResultsFilesystem;

    constructor(directory: string, filesystem: ResultsFilesystem) {
        this.directory = directory;
        this.filesystem = filesystem;
    }

    /** The plan, or undefined before one is saved */
    plan(): PlannedRun[] | undefined {
        return this.read(ResultsDirectory.planFile, Plan);
    }

    savePlan(runs: readonly PlannedRun[]): void {
        writeJsonTo(this.filesystem, join(this.directory, ResultsDirectory.planFile), runs);
    }

    /** What the runs evaluated, or undefined before it's saved */
    conditions(): Conditions | undefined {
        return this.read('conditions.json', Conditions);
    }

    saveConditions(conditions: Conditions): void {
        writeJsonTo(this.filesystem, join(this.directory, 'conditions.json'), conditions);
    }

    run(id: string): ResultFiles {
        const directory = join(this.directory, 'runs', id);
        return {
            directory,
            result: join(directory, 'result.json'),
            stream: join(directory, 'stream.jsonl'),
            agentLog: join(directory, 'agent.log'),
            diff: join(directory, 'diff.patch'),
            reply: join(directory, 'reply.md'),
            tscLog: join(directory, 'tsc.log'),
            testLog: join(directory, 'test.log'),
            testWrongLog: join(directory, 'test.wrong.log'),
            shell: join(directory, 'shell.json'),
        };
    }

    hasResult(id: string): boolean {
        return this.filesystem.exists(this.run(id).result);
    }

    result(id: string): RunRecord {
        const record = this.read(join('runs', id, 'result.json'), RunRecord);
        if (record === undefined) {
            throw new Error(`${ this.run(id).result } doesn't exist`);
        }
        if (record.id !== id) {
            throw new Error(`${ this.run(id).result } is run ${ record.id }'s, not ${ id }'s`);
        }
        return record;
    }

    saveResult(record: RunRecord): void {
        writeJsonTo(this.filesystem, this.run(record.id).result, record);
    }

    /** The shell calls of a run that ran the project's tests, and what its sandbox refused, or undefined before it's saved */
    shell(id: string): ShellRecord | undefined {
        return this.read(join('runs', id, 'shell.json'), ShellRecord);
    }

    /** A run's diff or reply, or undefined where it has none */
    readRun(id: string, file: 'diff' | 'reply'): string | undefined {
        return this.filesystem.readFile(this.run(id)[file]);
    }

    /** summary.json and summary.md */
    saveSummary(summary: Summary): void {
        writeJsonTo(this.filesystem, join(this.directory, 'summary.json'), summary);
        this.filesystem.writeFile(join(this.directory, 'summary.md'), summary.toMarkdown());
    }

    /** The lockfile saved for a template's projects, `lockfiles/<template>/package-lock.json` */
    lockfile(template: string): string {
        if (! isSafeName(template)) {
            throw new Error(`a template is named ${ JSON.stringify(template) }, which would lead out of ${ join(this.directory, 'lockfiles') }`);
        }
        return join(this.directory, 'lockfiles', template, 'package-lock.json');
    }

    private read<T>(file: string, schema: z.ZodType<T>): T | undefined {
        const path = join(this.directory, file);
        const text = this.filesystem.readFile(path);
        return text === undefined ? undefined : validated(schema, parseJson(text, path), path);
    }
}

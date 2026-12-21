// check-references <specs>: checks that the reference solution of every case of a specs directory passes, and fails
// with its expected value made wrong.
import { cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import type { CommandModule } from 'yargs';

import { ensurePortFree, withApiServer } from '../api-server.ts';
import { CaseProjects, type CaseReferenceCheck, CaseReferenceChecks, ReferenceResults } from '../case-references.ts';
import { run } from '../child-processes.ts';
import { type Config, loadConfig, workspaceRoot } from '../config.ts';
import { nodeFilesystem } from '../filesystem.ts';
import { checkTemplateCommit, packPackages, prepareProject } from '../project.ts';
import { filesIn } from '../rules.ts';
import { RunRepository } from '../run-repository.ts';
import { type CheckOptions, resultOf } from '../runs.ts';
import { checksSandbox } from '../sandbox.ts';
import { Work } from '../work.ts';
import { WorkingCopyPaths } from '../working-copy-paths.ts';
import { counted, log, templateOf, validSpecs } from './specs-directory.ts';
import { notEmpty } from './usage.ts';

export interface CheckReferencesArguments {
    /** The specs directory whose cases' references it checks */
    specs: string;
    /** Where the results go: `<out>/check-references` */
    out: string;
    /** A clone of the template the specs' projects start from */
    template: string;
    /** Where the projects and the working copies go, outside any repository */
    work: string;
    /** Run tsc and npm test without a sandbox where sandbox-exec isn't available, rather than refuse to */
    unsandboxed: boolean;
}

interface Options {
    'specs': string;
    'out': string;
    'template'?: string;
    'work'?: string;
    'unsandboxed': boolean;
}

/** The check-references command, which resolves the directories it's given against `cwd`, and gives them to `handler` */
export function checkReferencesCommand(cwd: string, handler: (args: CheckReferencesArguments) => Promise<void>): CommandModule<object, Options> {
    return {
        command: 'check-references <specs>',
        describe: "Checks that every case's reference solution passes, and fails with its expected value made wrong",
        builder: yargs => yargs
            .positional('specs', { type: 'string', demandOption: true, describe: 'The specs directory' })
            .option('out', { type: 'string', demandOption: true, requiresArg: true, describe: 'Where the results go, in check-references/' })
            .option('template', { type: 'string', requiresArg: true, describe: 'A clone of the template the projects start from; by default, serenity-js-mocha-template next to the monorepo' })
            .option('work', { type: 'string', requiresArg: true, describe: "Where the tarballs, the project and the working copies go; by default, in the system's temporary directory" })
            .option('unsandboxed', { type: 'boolean', default: false, describe: "Runs tsc and npm test without a sandbox, where sandbox-exec isn't available" })
            .check(notEmpty('specs', 'out', 'template', 'work')),
        handler: argv => {
            return handler({
                specs: resolve(cwd, argv.specs),
                out: resolve(cwd, argv.out),
                template: resolve(cwd, argv.template ?? join(dirname(workspaceRoot), 'serenity-js-mocha-template')),
                work: resolve(cwd, argv.work ?? join(tmpdir(), 'skill-evaluator')),
                unsandboxed: argv.unsandboxed,
            });
        },
    };
}

/**
 * Checks the references of every case of the specs directory, as checkCaseReferences does. It runs tsc and npm test as
 * the evaluation's checks run, under sandbox-exec, so it refuses to check anything where sandbox-exec can't start,
 * unless it's given --unsandboxed.
 */
export async function checkReferences(
    args: CheckReferencesArguments,
    { sandboxProblems: problems, config = loadConfig() }: { sandboxProblems?: () => string[], config?: Config } = {},
): Promise<void> {
    const sandbox = checksSandbox(process.platform, { unsandboxed: args.unsandboxed });
    const refusals = problems ? problems() : sandbox.problems;
    if (refusals.length > 0) {
        throw new Error(`nothing checked: ${ refusals.join('; ') }`);
    }
    await checkCaseReferences(args, args.specs, { checks: sandbox.checks, config });
}

/**
 * Checks the references of every case of a specs directory: each in its project, the template at the projects' commit
 * with the packages installed without their skills, the project's fixture and its replacements, with a local API
 * server of its own. It refuses specs that aren't valid, and specs whose projects start
 * from more than one template, since --template is a clone of one, before it packs or prepares anything.
 */
async function checkCaseReferences(args: CheckReferencesArguments, directory: string, { checks: options, config }: { checks: CheckOptions, config: Config }): Promise<void> {
    const specs = validSpecs(directory);
    const { commit } = templateOf(specs, 'check-references checks the references in one');
    await ensurePortFree(config.apiServer.port);
    checkTemplateCommit(args.template, commit);
    const store = ReferenceResults.in(args.out);
    mkdirSync(store.directory, { recursive: true });

    log(`packing the packages the template needs, from ${ workspaceRoot }`);
    const packed = packPackages({ directory: args.template, commit }, args.work);
    log(`installing the packages, with their skills deleted, into a copy of ${ args.template }, at ${ commit }`);
    const project = prepareProject({ directory: args.template, commit }, packed.tarballs, args.work, store.savedLockfile, { name: 'without-skills', skillDirectories: [] });

    const filesystem = nodeFilesystem();
    const references = new CaseReferenceChecks({
        projects: new CaseProjects({ filesystem, paths: new WorkingCopyPaths(filesystem) }),
        filesystem,
        repository: new RunRepository({ run, filesystem, host: process.env, repositories: new Work(args.work).repositories }),
        copyProject: (from, to) => cpSync(from, to, { recursive: true, verbatimSymlinks: true }),
        filesIn,
        command: (command, commandArgs, { cwd, logFile, timeoutMinutes, directories }) => resultOf(command, commandArgs, cwd, logFile, timeoutMinutes, { ...options, directories }),
        work: new Work(args.work),
        results: store,
        testTimeoutMinutes: config.testTimeoutMinutes,
    });
    const checks: CaseReferenceCheck[] = [];
    for (const found of specs.cases.values()) {
        const check = await withApiServer(store.referenceServerLog(found.name), config.apiServer.port, server =>
            references.check(found, specs.projects.get(found.definition.project)!, project, server));
        console.log(String(check));
        checks.push(check);
    }
    const failed = checks.filter(check => ! check.ok).map(check => check.name);
    if (failed.length > 0) {
        throw new Error(`${ failed.length } of ${ counted(checks.length, 'case') }' references failed their check: ${ failed.join(', ') }`);
    }
    log(`the references of all ${ counted(checks.length, 'case') } pass, ${ checks.filter(check => check.madeWrong).length } of them fail with their expected values made wrong, ${ checks.filter(check => check.wrongAnswers).length } fail against their cases' wrong answers, and ${ checks.filter(check => check.patterns > 0).length } pass their cases' done patterns`);
}

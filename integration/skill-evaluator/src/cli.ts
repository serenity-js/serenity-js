// pnpm run eval validate <specs>
// pnpm run eval check-references <specs> --out <dir> [--template <dir>] [--work <dir>] [--unsandboxed]
// pnpm run eval run <specs> [--agents kiro,copilot] [--repeats <n>] [--cases <case>,…] [--conditions with-skills,without-skills] [--out <dir>] [--template <dir>] [--work <dir>]
//
// Checks a specs directory and the reference solutions of its cases, and runs the agents on them. Each command is a
// module of its own, in commands/, as yargs composes them.
import { homedir, tmpdir } from 'node:os';

import yargs, { type Argv } from 'yargs';

import { nodeToolLookup, ToolFinder } from './agent-tools.ts';
import { adapterOf, versionOf } from './agents/index.ts';
import { ensurePortFree, withApiServer } from './api-server.ts';
import { run, spawnWithTimeout } from './child-processes.ts';
import { checkReferences, type CheckReferencesArguments, checkReferencesCommand } from './commands/check-references.ts';
import { preparedProjects, type RunArguments, runCases, runCommand, runTemporaryDirectory } from './commands/run.ts';
import { log } from './commands/specs-directory.ts';
import { UsageError } from './commands/usage.ts';
import { type ValidateArguments, validateCommand, validateSpecs } from './commands/validate.ts';
import { loadConfig } from './config.ts';
import { nodeFilesystem } from './filesystem.ts';
import { commitOf } from './git.ts';
import { unreachable } from './outcome.ts';
import { cryptoRandomness } from './plan.ts';
import { resultOf } from './runs.ts';
import { sandboxProblems } from './sandbox.ts';
import { hashOf } from './tree.ts';

/** What each command does, given its arguments */
export interface Commands {
    validate: (args: ValidateArguments) => Promise<void>;
    checkReferences: (args: CheckReferencesArguments) => Promise<void>;
    run: (args: RunArguments) => Promise<void>;
}

// the flags the commands were, and the option the specs directory was, before they were yargs commands
const RENAMED: ReadonlyArray<[ RegExp, string ]> = [
    [ /^--validate(=|$)/, '--validate is the validate command now: skill-evaluator validate <specs>' ],
    [ /^--check-references(=|$)/, '--check-references is the check-references command now: skill-evaluator check-references <specs>' ],
    [ /^--specs(=|$)/, '--specs is no option: the specs directory follows the command, as in validate <specs>' ],
];

/** The command line, `argv`, with its directories resolved against `cwd`, which calls the command it names */
export function commandLine(argv: string[], cwd: string, commands: Commands, now: () => Date = () => new Date()): Argv {
    // pnpm run passes a -- on, which would make yargs take the command for an argument
    const args = argv[0] === '--' ? argv.slice(1) : argv;
    // yargs would say only that there's no command, or check another directory than the one given
    const options = args.includes('--') ? args.slice(0, args.indexOf('--')) : args;
    const renamed = RENAMED.find(([ flag ]) => options.some(argument => flag.test(argument)));
    if (renamed) {
        throw new UsageError(renamed[1]);
    }
    return yargs(args)
        .scriptName('skill-evaluator')
        // an option is only ever its own name, and once: no --no-<option>, no camel case, and anything after a -- kept, to be refused
        .parserConfiguration({ 'duplicate-arguments-array': false, 'boolean-negation': false, 'camel-case-expansion': false, 'populate--': true })
        .command(validateCommand(cwd, commands.validate))
        .command(checkReferencesCommand(cwd, commands.checkReferences))
        .command(runCommand(cwd, now, commands.run))
        .demandCommand(1, 1, 'Name a command: validate, check-references or run')
        .check(parsed => {
            const rest = (parsed['--'] as unknown[] | undefined) ?? [];
            if (rest.length > 0) {
                throw new Error(`Unknown argument: ${ rest.join(' ') }`);
            }
            return true;
        }, true)
        .strict()
        .version(false)
        .help()
        .exitProcess(false)
        .fail((message: string | null, error: Error | undefined) => {
            // yargs says what's wrong with the command line in `message`. For an error a command's handler throws, it
            // calls this with the error, and rethrows that error itself, whatever this throws
            throw message ? new UsageError(message) : error;
        });
}

if (import.meta.main) {
    let cli: Argv | undefined;
    try {
        cli = commandLine(process.argv.slice(2), process.cwd(), {
            validate: async ({ specs }) => validateSpecs(specs),
            checkReferences: args => checkReferences(args),
            run: args => {
                const config = loadConfig();
                return runCases(args, {
                    config,
                    host: process.env,
                    userHome: homedir(),
                    prepare: preparedProjects(args, log),
                    withServer: (serverLog, use) => withApiServer(serverLog, config.apiServer.port, use),
                    tools: new ToolFinder(nodeToolLookup()).find(process.env),
                    locate: command => new ToolFinder(nodeToolLookup()).locate(command, process.env),
                    temporaryDirectory: id => runTemporaryDirectory(tmpdir(), id),
                    checkPort: () => ensurePortFree(config.apiServer.port),
                    checks: (command, commandArgs, { cwd, logFile, timeoutMinutes, directories, realDirectory }) => resultOf(command, commandArgs, cwd, logFile, timeoutMinutes, { directories, realDirectory }),
                    checksSandboxProblems: () => sandboxProblems(process.platform),
                    probe: urls => unreachable(urls),
                    commitOf: commitOf(run, process.env),
                    hashOf,
                    startAgent: spawnWithTimeout,
                    versionOf: agent => versionOf(adapterOf(agent)),
                    randomness: cryptoRandomness,
                    filesystem: nodeFilesystem(),
                    log,
                });
            },
        });
        await cli.parseAsync();
    }
    catch (error) {
        // a renamed flag is refused before there's a command line to show the help of
        if (error instanceof UsageError && cli) {
            console.error(await cli.getHelp());
            console.error('');
        }
        console.error(`skill-evaluator: ${ (error as Error).message }`);
        process.exitCode = 1;
    }
}

import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { commandLine } from '../src/cli.ts';
import type { CheckReferencesArguments } from '../src/commands/check-references.ts';
import type { RunArguments } from '../src/commands/run.ts';
import { UsageError } from '../src/commands/usage.ts';
import type { ValidateArguments } from '../src/commands/validate.ts';
import { evalRoot, workspaceRoot } from '../src/config.ts';

/** What the command line calls, with what, instead of running it */
async function parsed(argv: string[], cwd = '/cwd'): Promise<{ validate?: ValidateArguments, checkReferences?: CheckReferencesArguments, run?: RunArguments }> {
    const called: { validate?: ValidateArguments, checkReferences?: CheckReferencesArguments, run?: RunArguments } = {};
    // yargs throws a mistake in the command line before parseAsync returns its promise
    await commandLine(argv, cwd, {
        validate: async args => {
            called.validate = args;
        },
        checkReferences: async args => {
            called.checkReferences = args;
        },
        run: async args => {
            called.run = args;
        },
    }, () => new Date('2026-12-07T09:30:15.123Z')).parseAsync();
    return called;
}

/** That the command line is refused as a mistake in it, with `message` */
async function refused(argv: string[], message: string | RegExp): Promise<void> {
    const error = await parsed(argv).then(() => undefined, (thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(UsageError);
    expect(error).toHaveProperty('name', 'UsageError');
    expect((error as Error).message).toMatch(message);
}

describe('the command line', () => {

    describe('validate', () => {

        it('checks the specs directory it is given, resolved against the working directory', async () => {
            expect(await parsed([ 'validate', 'specs' ], '/cwd/here')).toEqual({ validate: { specs: '/cwd/here/specs' } });
        });

        it('needs the specs directory, and takes nothing else', async () => {
            await refused([ 'validate' ], 'Not enough non-option arguments: got 0, need at least 1');
            await refused([ 'validate', 'specs', '--out', '/out' ], 'Unknown argument: out');
            await refused([ 'validate', 'specs', 'more' ], 'Unknown argument: more');
        });
    });

    describe('check-references', () => {

        const required = [ '--out', '/out' ];

        it('takes the specs directory and where the results go, and finds the template next to the monorepo', async () => {
            expect(await parsed([ 'check-references', '/specs', ...required ])).toEqual({ checkReferences: {
                specs: '/specs',
                out: '/out',
                template: join(dirname(workspaceRoot), 'serenity-js-mocha-template'),
                work: join(tmpdir(), 'skill-evaluator'),
                unsandboxed: false,
            } });
        });

        it("takes --unsandboxed, for the checks where sandbox-exec isn't available", async () => {
            expect((await parsed([ 'check-references', '/specs', ...required, '--unsandboxed' ])).checkReferences).toMatchObject({ unsandboxed: true });
        });

        it('resolves the directories it is given against the working directory', async () => {
            const { checkReferences } = await parsed([ 'check-references', 'specs', '--out', 'results', '--work', 'runs', '--template', 'template' ], '/cwd/here');

            expect(checkReferences).toEqual({ specs: '/cwd/here/specs', out: '/cwd/here/results', work: '/cwd/here/runs', template: '/cwd/here/template', unsandboxed: false });
        });

        it('takes an option as --name=value too, and the last of one given twice', async () => {
            expect((await parsed([ 'check-references', '/specs', ...required, '--out=/a', '--out', '/b' ])).checkReferences).toMatchObject({ out: '/b' });
        });

        it('finds the template next to the monorepo the harness is part of', () => {
            expect(join(workspaceRoot, 'integration', 'skill-evaluator')).toBe(evalRoot);
        });

        it("refuses --serenity-js: the packages are the harness's own dependencies", async () => {
            await refused([ 'check-references', '/specs', ...required, '--serenity-js', '/s' ], 'Unknown argument: serenity-js');
        });

        it('needs the specs directory and where the results go', async () => {
            await refused([ 'check-references', ...required ], 'Not enough non-option arguments: got 0, need at least 1');
            await refused([ 'check-references', '/specs' ], 'Missing required argument: out');
            await refused([ 'check-references', '/specs', '--out' ], 'Not enough arguments following: out');
        });

        it.each([ '--calibrate', '--dry-run', '--pilot', '--smoke', '--summarise', '--compare' ])('refuses %s, which is no option of it', flag => {
            return refused([ 'check-references', '/specs', ...required, flag ], `Unknown argument: ${ flag.slice(2) }`);
        });
    });

    describe('run', () => {

        it('runs every case by every agent once, with skills and without, with the results in target/ and the work in a directory of its own, both named by when it started, and the template next to the monorepo', async () => {
            expect(await parsed([ 'run', 'specs' ], '/cwd')).toEqual({ run: {
                specs: '/cwd/specs',
                out: join(evalRoot, 'target', '2026-12-07T09-30-15-123Z'),
                template: join(dirname(workspaceRoot), 'serenity-js-mocha-template'),
                work: join(tmpdir(), 'skill-evaluator', 'run-2026-12-07T09-30-15-123Z'),
                agents: [ 'kiro', 'copilot' ],
                repeats: 1,
                cases: undefined,
                conditions: [ 'with-skills', 'without-skills' ],
            } });
        });

        it('takes the agents, the repeats, the cases and where the results go', async () => {
            expect((await parsed([ 'run', 'specs', '--agents', 'copilot', '--repeats', '3', '--cases', 'greet-a-visitor,greet-a-guest', '--out', 'results' ])).run)
                .toMatchObject({ agents: [ 'copilot' ], repeats: 3, cases: [ 'greet-a-visitor', 'greet-a-guest' ], out: '/cwd/results' });
        });

        it('takes the conditions to run the cases in, with skills, without, or both', async () => {
            expect((await parsed([ 'run', 'specs', '--conditions', 'without-skills' ])).run).toMatchObject({ conditions: [ 'without-skills' ] });
            expect((await parsed([ 'run', 'specs', '--conditions', 'without-skills,with-skills' ])).run).toMatchObject({ conditions: [ 'without-skills', 'with-skills' ] });
            await refused([ 'run', 'specs', '--conditions', 'with-skills,half-skills' ], '--conditions names half-skills, not of with-skills, without-skills');
            await refused([ 'run', 'specs', '--conditions', ',' ], '--conditions names none, not of with-skills, without-skills');
        });

        it("refuses --serenity-js: the packages are the harness's own dependencies", async () => {
            await refused([ 'run', 'specs', '--serenity-js', '/s' ], 'Unknown argument: serenity-js');
        });

        it('needs the specs directory', async () => {
            await refused([ 'run' ], 'Not enough non-option arguments: got 0, need at least 1');
        });

        it('refuses an agent it does not know, and a number of repeats that is not one', async () => {
            await refused([ 'run', 'specs', '--agents', 'kiro,claude' ], '--agents names claude, not of kiro, copilot');
            await refused([ 'run', 'specs', '--agents', ',' ], '--agents names none, not of kiro, copilot');
            await refused([ 'run', 'specs', '--repeats', '0' ], '--repeats is 0, not a whole number, 1 or more');
            await refused([ 'run', 'specs', '--repeats', '1.5' ], '--repeats is 1.5, not a whole number, 1 or more');
        });

        it('refuses an empty --out or --cases', async () => {
            await refused([ 'run', 'specs', '--out=' ], 'out is empty: give it a directory');
            await refused([ 'run', 'specs', '--cases=' ], '--cases names none: give it the cases to run, as a,b');
        });
    });

    it.each([
        [ 'an empty specs directory', [ 'validate', '' ], 'specs' ],
        [ 'an empty specs directory to check the references of', [ 'check-references', '', '--out', '/o' ], 'specs' ],
        [ 'an empty --out', [ 'check-references', '/specs', '--out=' ], 'out' ],
        [ 'an empty --work, which would put the work directory where it runs', [ 'check-references', '/specs', '--out', '/o', '--work', '' ], 'work' ],
        [ 'an empty --template', [ 'check-references', '/specs', '--out', '/o', '--template=' ], 'template' ],
    ])('refuses %s, rather than take it for the working directory', async (_, argv, name) => {
        await refused(argv, `${ name } is empty: give it a directory`);
    });

    it.each([ '--no-out', '--no-work', '--no-template', '--no-unsandboxed' ])('refuses %s, which no option takes', async option => {
        await refused([ 'check-references', '/specs', '--out', '/o', option ], /^Unknown argument/);
    });

    it('refuses --specs, saying the specs directory follows the command, rather than check another one', async () => {
        await refused([ 'validate', 'specs', '--specs', 'other' ], '--specs is no option: the specs directory follows the command, as in validate <specs>');
    });

    it.each([ 'validate', 'check-references' ])('refuses the flag --%s, saying it is a command now', async command => {
        await refused([ `--${ command }`, '--specs', 'specs' ], `--${ command } is the ${ command } command now: skill-evaluator ${ command } <specs>`);
    });

    it('refuses arguments after a --, rather than drop them, whatever they are', async () => {
        await refused([ 'validate', 'specs', '--', 'more' ], 'Unknown argument: more');
        await refused([ 'validate', 'specs', '--', '--specs' ], 'Unknown argument: --specs');
    });

    it('needs one command, and refuses one it does not know', async () => {
        await refused([], 'Name a command: validate, check-references or run');
        await refused([ 'calibrate' ], 'Unknown argument: calibrate');
    });

    it("ignores the -- that pnpm run passes on before the command's own arguments", async () => {
        expect(await parsed([ '--', 'validate', 'specs' ])).toEqual({ validate: { specs: '/cwd/specs' } });
    });

    it("passes on what the command throws, rather than taking it for the command line's mistake", async () => {
        const failing = commandLine([ 'validate', 'specs' ], '/cwd', {
            validate: async () => {
                throw new Error('specs has 1 problem');
            },
            checkReferences: async () => undefined,
            run: async () => undefined,
        });

        await expect(failing.parseAsync()).rejects.toThrow(new Error('specs has 1 problem'));
        await expect(commandLine([ 'validate', 'specs' ], '/cwd', { validate: async () => {
            throw new Error('x');
        }, checkReferences: async () => undefined, run: async () => undefined }).parseAsync()).rejects.not.toBeInstanceOf(UsageError);
    });
});

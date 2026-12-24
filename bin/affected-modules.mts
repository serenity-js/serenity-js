/**
 * Lists the modules a change affects: the directories under `packages/`, `integration/` and `examples/` that hold
 * changed files, as JSON, e.g. `{ "packages": [ "core" ], "integration": [ "skill-evaluator" ], "examples": [] }`.
 *
 * Usage: node bin/affected-modules.mts <base> [<head>]
 *        node bin/affected-modules.mts --github
 *        (run by the affected-modules action, in .github/actions, with Node.js's own type stripping, so it
 *        needs no dependencies installed, and imports only Node.js's own modules)
 *
 * With `--github`, the base comes from the GitHub Actions event: a pull request is compared with the tip of its base
 * branch, and a push with the commit the branch pointed to before it. When there's no base to compare with, or git
 * can't compare with it, every module counts as affected, so the jobs that depend on the result run rather than skip.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface AffectedModules {
    packages: string[];
    integration: string[];
    examples: string[];
}

const MODULE = /^(packages|integration|examples)\/([^/]+)\/./;

/** The modules that hold the files, each listed once, in alphabetical order. */
export function affectedModules(files: string[]): AffectedModules {
    const modules: Record<keyof AffectedModules, Set<string>> = {
        packages:       new Set(),
        integration:    new Set(),
        examples:       new Set(),
    };

    for (const file of files) {
        const [ , group, name ] = MODULE.exec(file) ?? [];
        if (group && name) {
            modules[group as keyof AffectedModules].add(name);
        }
    }

    return {
        packages:       [ ...modules.packages ].sort(),
        integration:    [ ...modules.integration ].sort(),
        examples:       [ ...modules.examples ].sort(),
    };
}

const NO_COMMIT = /^0+$/;

/**
 * The commit to compare HEAD with for a GitHub Actions event, or `undefined` when there's none.
 *
 * On `pull_request`, GitHub checks out a merge commit of the pull request into its base branch, so its first parent
 * is the tip of the base branch. On `push`, `before` is the commit the branch pointed to before the push, or zeros
 * when the push created the branch.
 */
export function baseOf(eventName: string, event: { before?: string }): string | undefined {
    if (eventName === 'pull_request') {
        return 'HEAD^1';
    }
    if (eventName === 'push' && event.before && ! NO_COMMIT.test(event.before)) {
        return event.before;
    }
    return undefined;
}

const USAGE = 'usage: affected-modules <base> [<head>] | --github';

export type Arguments =
    | { mode: 'range', base: string, head: string }
    | { mode: 'github' };

/** The command-line arguments: a range of commits to compare, or `--github` to work it out from the event. */
export function parseArguments(argv: string[]): Arguments {
    if (argv.length === 1 && argv[0] === '--github') {
        return { mode: 'github' };
    }
    if (argv.length < 1 || argv.length > 2 || argv.some(argument => argument.startsWith('-'))) {
        throw new Error(USAGE);
    }
    const [ base, head = 'HEAD' ] = argv;
    return { mode: 'range', base, head };
}

function git(...args: string[]): string[] {
    return execFileSync('git', args, { encoding: 'utf8' }).split('\n').filter(Boolean);
}

function changedFiles(base: string, head: string): string[] {
    return git('diff', '--name-only', base, head);
}

/** The files changed since the event's base, or every file in the repository when that can't be worked out. */
function filesChangedInGitHubEvent(): string[] {
    const eventName = process.env.GITHUB_EVENT_NAME ?? '';
    const event = process.env.GITHUB_EVENT_PATH
        ? JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'))
        : {};

    const base = baseOf(eventName, event);
    if (! base) {
        console.error(`affected-modules: nothing to compare with on a "${ eventName }" event, so every module counts as affected`);
        return git('ls-files');
    }

    try {
        if (base !== 'HEAD^1') {
            git('fetch', '--quiet', '--depth=1', 'origin', base);
        }
        return changedFiles(base, 'HEAD');
    }
    catch (error) {
        console.error(`affected-modules: couldn't compare HEAD with ${ base }, so every module counts as affected: ${ (error as Error).message }`);
        return git('ls-files');
    }
}

const isEntryPoint = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntryPoint) {
    try {
        const args = parseArguments(process.argv.slice(2));
        const files = args.mode === 'github'
            ? filesChangedInGitHubEvent()
            : changedFiles(args.base, args.head);

        console.log(JSON.stringify(affectedModules(files)));
    }
    catch (error) {
        console.error(`affected-modules: ${ (error as Error).message }`);
        process.exitCode = 1;
    }
}

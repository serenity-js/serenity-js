// A specs directory: what the harness evaluates, kept apart from the harness, in a repository of its own.
// cases/<case>/ is a request, with its prompt.md, its case.json and its reference solution in expected/;
// projects/<project>/ is a starting project, with its project.json, and the fixture/ copied over its template; and
// rules/<rule>/ is a rule, as rules.ts reads it. Specs.read loads one, and validate says everything that's wrong with
// it, each problem with its file, without a template, the compiled packages or the network.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';

import fg from 'fast-glob';
import { z } from 'zod';

import type { WrongAnswer } from '../server/wrong-answers.ts';
import { type ApiServerUrls, fillInUrls } from './api-server.ts';
import { DONE_PATTERN, type DoneCheck, DonePattern, type DonePatternDefinition, isUnder, UNCHANGED, Unchanged, WRONG_ANSWER, wrongAnswerProblems } from './done.ts';
import { gitEntryProblem } from './git.ts';
import { type Api, APIS } from './outcome.ts';
import { madeWrong, markersIn, referenceFilesOf } from './references.ts';
import { type DirectoryDiff, type Entries, entryProblems, isDirectory, isFile, Rule, SKILL_FILE } from './rules.ts';
import { isReservedVariable } from './run-environment.ts';
import { exclusionsOf } from './run-repository.ts';
import { parseJson, problemsIn, recordOf } from './schemas/problems.ts';
import { filesUnder, gitEntriesUnder, WALK } from './tree.ts';
import { isVariableName, projectPathProblem } from './working-copy-paths.ts';

/** cases/<case>/case.json. The prompt is cases/<case>/prompt.md, and the reference solution is cases/<case>/expected/ */
export interface CaseDefinition {
    /** What kind of request it is, for people reading the results */
    kind: string;
    /** The starting project: projects/<project> */
    project: string;
    /** The rules whose right answer the case exercises. Every rule is scored on every run, whether the case lists it or not */
    rules: string[];
    /**
     * The skill files an agent has to read, as <package>/<skill>/<path>. An empty list makes the case one whose loading
     * is n/a, whatever the run reads, which its results record
     */
    skills: string[];
    /** The local API server's APIs its scenarios call, which the harness probes when npm test fails */
    apis: Api[];
    /**
     * The answers the local API server gives wrongly, once a run's npm test has passed, for it to run again: a run
     * whose tests still pass says they pass when the API gives the wrong answer, so it's incorrect
     */
    wrongAnswers?: WrongAnswer[];
    /** What the finished change must contain, or must no longer contain: a run that doesn't pass these is incorrect */
    done?: DonePatternDefinition[];
    /** The files and directories of the project the run must leave as they started */
    unchanged?: string[];
    /** Why the case has no `wrongAnswers`, `done` or `unchanged`, when it has none */
    noDoneChecks?: string;
}

/** projects/<project>/project.json. projects/<project>/fixture/, when there is one, is copied over the template */
export interface ProjectDefinition {
    template: {
        /** Such as `https://github.com/serenity-js/serenity-js-mocha-template` */
        repository: string;
        commit: string;
    };
    /**
     * Text to replace before the run's first commit, so that the agent's diff doesn't contain the change. {{mathjs}}
     * and {{frankfurter}} are the local API server's URLs
     */
    replacements?: Array<{ file: string, text: string, with: string }>;
    /** Directories the project's code reads and writes, by environment variable, such as { JOBS_DIR: 'jobs' } */
    directories?: Record<string, string>;
    /** Paths the project's tests write, such as `reports/`, left out of the diff */
    ignored?: string[];
}

const aString = z.string({ error: 'a string' });
const listOf = <T extends z.ZodType>(item: T) => z.array(item, { error: 'a list' });

/**
 * A commit, as the files the harness reads name one: hexadecimal, and nothing else. That's what keeps it out of the
 * syntax a command would read it as something other than an object: no `-` to make it an option, which
 * `git archive --output=<file>` would answer by truncating that file before failing, and no `:`, `..` or `@{` to make
 * it a path or another revision. It takes any length, since how far a commit is abbreviated says nothing about that.
 */
const aCommit = z.string({ error: 'a commit SHA, as hexadecimal' }).regex(/^[0-9a-f]+$/, { error: 'a commit SHA, as hexadecimal' });

const SKILL_FILE_EXPECTED = 'a skill file, as <package>/<skill>/<path>';

const CASE = z.strictObject({
    kind: aString,
    project: aString,
    rules: listOf(aString),
    // a path that leads out of the package's skills/ isn't one: a segment of `.` or `..`
    skills: listOf(z.string({ error: SKILL_FILE_EXPECTED }).regex(SKILL_FILE, { error: SKILL_FILE_EXPECTED })
        .refine(file => file.split('/').every(segment => segment !== '.' && segment !== '..'), { error: SKILL_FILE_EXPECTED })),
    apis: listOf(z.enum(APIS, { error: `one of ${ APIS.join(', ') }` })),
    wrongAnswers: listOf(WRONG_ANSWER).optional(),
    done: listOf(DONE_PATTERN).optional(),
    unchanged: UNCHANGED.optional(),
    noDoneChecks: aString.optional(),
}, { error: 'an object' });

const PROJECT = z.strictObject({
    template: z.strictObject({ repository: aString, commit: aCommit }, { error: 'an object' }),
    replacements: listOf(z.strictObject({ file: aString, text: aString, with: aString }, { error: 'an object' })).optional(),
    directories: recordOf(aString).optional(),
    ignored: listOf(aString).optional(),
}, { error: 'an object' });

/** `location`'s JSON, as `file` names it, when it passes `schema`; otherwise undefined, with what's wrong with it in `problems` */
function readJson<T>(location: string, file: string, schema: z.ZodType<T>, problems: string[]): T | undefined {
    try {
        const json = parseJson(readFileSync(location, 'utf8'), file);
        const found = problemsIn(schema, json, file);
        problems.push(...found);
        return found.length === 0 ? json as T : undefined;
    }
    catch (error) {
        problems.push((error as Error).message);
        return undefined;
    }
}

/** A case: the request an agent gets, the project it starts from, and its reference solution. */
export class Case {

    static read(directory: string, name: string, shown: string, problems: string[]): Case | undefined {
        problems.push(...entryProblems(directory, shown, { entries: CASE_ENTRIES, required: Object.keys(CASE_ENTRIES), what: 'a case, which holds prompt.md, case.json and expected/' }));
        const definition = isFile(join(directory, 'case.json')) ? readJson<CaseDefinition>(join(directory, 'case.json'), `${ shown }/case.json`, CASE, problems) : undefined;
        const expected = join(directory, 'expected');
        if (isDirectory(expected)) {
            problems.push(...Case.markerProblems(expected, `${ shown }/expected`));
        }
        const prompt = join(directory, 'prompt.md');
        const checks = definition ? Case.doneProblems(definition, `${ shown }/case.json`) : [];
        problems.push(...checks);
        return definition && isFile(prompt) ? new Case(name, shown, definition, readFileSync(prompt, 'utf8'), expected, checks.length === 0) : undefined;
    }

    /**
     * What's wrong with what the case says makes a run correct besides its tests passing, that its shape doesn't say:
     * it says something, or why it says nothing, not both; each wrong answer is for an API the case calls and isn't the
     * right one; and each done pattern's paths, text and rule can be used
     */
    private static doneProblems(definition: CaseDefinition, file: string): string[] {
        const { wrongAnswers = [], done = [], unchanged = [], noDoneChecks } = definition;
        const says = wrongAnswers.length > 0 || done.length > 0 || unchanged.length > 0;
        return [
            ...(! says && noDoneChecks === undefined ? [ `${ file } has no wrongAnswers, done patterns, unchanged paths or noDoneChecks: say what makes a run correct besides its tests passing, or why there is nothing to say` ] : []),
            ...(says && noDoneChecks !== undefined ? [ `${ file } has noDoneChecks, which says why it has none, and has ${ wrongAnswers.length > 0 ? 'wrongAnswers' : done.length > 0 ? 'done patterns' : 'unchanged paths' }` ] : []),
            ...wrongAnswers.flatMap((answer, index) => [
                ...(definition.apis.includes(answer.api) ? [] : [ `${ file }: wrongAnswers[${ index }] is for the ${ answer.api } API, which the case's apis don't list` ]),
                ...wrongAnswerProblems(answer, `${ file }: wrongAnswers[${ index }]`),
            ]),
            ...done.flatMap((pattern, index) => DonePattern.problemsOf(pattern, `${ file }: done[${ index }]`)),
            ...Unchanged.problemsOf(unchanged, `${ file }: unchanged`),
        ];
    }

    /** At most one `// wrong:` marker, with the value it makes wrong on its line; a reference without one is only checked to pass */
    private static markerProblems(expected: string, shown: string): string[] {
        const files = referenceFilesOf(expected);
        const markers = markersIn(files);
        if (markers.length > 1) {
            return [ `${ shown } has ${ markers.length } markers of its expected value, and may have one at most` ];
        }
        try {
            if (markers.length === 1) {
                madeWrong(files);
            }
            return [];
        }
        catch (error) {
            return [ `${ shown }/${ (error as Error).message }` ];
        }
    }

    readonly name: string;
    /** Its path in the specs directory, as problems name it */
    readonly shown: string;
    readonly definition: CaseDefinition;
    readonly prompt: string;
    /** Its reference solution's directory */
    readonly expected: string;
    /** The answers the local API server gives wrongly for the case's done checks; none for a case that says none, or whose done checks are wrong */
    readonly wrongAnswers: readonly WrongAnswer[];
    /** What the finished change must contain, or no longer contain; none for a case that says none, or whose done checks are wrong */
    readonly donePatterns: readonly DonePattern[];
    /** Every check of what the run left: its done patterns, and that it left its unchanged paths as they started */
    readonly doneChecks: readonly DoneCheck[];

    private constructor(name: string, shown: string, definition: CaseDefinition, prompt: string, expected: string, usable: boolean) {
        this.name = name;
        this.shown = shown;
        this.definition = definition;
        this.prompt = prompt;
        this.expected = expected;
        this.wrongAnswers = usable ? definition.wrongAnswers ?? [] : [];
        this.donePatterns = usable ? (definition.done ?? []).map(pattern => DonePattern.of(pattern)) : [];
        this.doneChecks = [ ...this.donePatterns, ...usable && definition.unchanged ? [ Unchanged.of(definition.unchanged) ] : [] ];
    }

    /** The files and directories of the project the case's done patterns look in, each once */
    donePaths(): string[] {
        return [ ...new Set(this.donePatterns.flatMap(pattern => pattern.in)) ];
    }

    /**
     * The skill files the case needs, as the agents' streams name the files they read: `<skill>/<path>`, without the
     * package that ships the skill, since a skill is read wherever it's linked, whichever package's it is
     */
    skillFiles(): string[] {
        return this.definition.skills.map(file => file.replace(/^(@[\w.-]+\/)?[\w.-]+\//, ''));
    }

    /** skillFiles, but for those of `unshipped`, as the case names them, by their package, which the packages don't ship */
    skillFilesExcept(unshipped: readonly string[]): string[] {
        const files = this.skillFiles();
        return this.definition.skills.flatMap((file, index) => unshipped.includes(file) ? [] : [ files[index] ]);
    }

    /**
     * What's wrong with the paths the case says a run leaves as they started, in the project it starts from: each must be
     * a path the project has, after its fixture and replacements, which a typo isn't, and mustn't be, or contain, one a
     * run's changes leave out, such as node_modules, since a change to it wouldn't show in the diff, whatever it did.
     * A path whose shape is wrong is left to `Unchanged.problemsOf`.
     */
    unchangedProblems(project: Project): string[] {
        const file = `${ this.shown }/case.json`;
        return (this.definition.unchanged ?? []).flatMap((path, index) => {
            if (Unchanged.problemsOf([ path ], 'unchanged').length > 0) {
                return [];
            }
            const problem = project.unchangedProblem(path);
            return problem === undefined ? [] : [ `${ file }: unchanged[${ index }] is ${ path }, which ${ problem }` ];
        });
    }

    /** What the case names that the specs don't have: its project, and its rules, by the names of their directories */
    referenceProblems(projects: ReadonlySet<string>, rules: ReadonlySet<string>): string[] {
        const file = `${ this.shown }/case.json`;
        return [
            ...(projects.has(this.definition.project) ? [] : [ `${ file }: project is "${ this.definition.project }", which isn't in projects/` ]),
            ...this.definition.rules.flatMap((rule, index) => rules.has(rule) ? [] : [ `${ file }: rules[${ index }] is "${ rule }", which isn't in rules/` ]),
        ];
    }
}

/** A starting project: a template at a commit, with a fixture copied over it. */
export class Project {

    static read(directory: string, name: string, shown: string, problems: string[]): Project | undefined {
        const file = join(directory, 'project.json');
        if (! isFile(file)) {
            problems.push(`${ shown }/project.json ${ existsSync(file) ? 'is a directory, not a file' : 'is missing' }`);
            return undefined;
        }
        const read = readJson<ProjectDefinition>(file, `${ shown }/project.json`, PROJECT, problems);
        const pathProblems = read ? Project.pathProblems(read, `${ shown }/project.json`) : [];
        problems.push(...pathProblems);
        const definition = pathProblems.length === 0 ? read : undefined;
        const fixture = join(directory, 'fixture');
        return definition ? new Project(name, shown, definition, isDirectory(fixture) ? fixture : undefined) : undefined;
    }

    /**
     * What's wrong with the paths and variables the project names, which the harness writes, deletes and sets outside
     * the checks' sandbox: each path must be inside the project, and each directory's variable one the checks don't
     * rely on
     */
    private static pathProblems(definition: ProjectDefinition, file: string): string[] {
        const shownPath = (path: string) => path === '' ? '""' : path;
        const pathProblem = (field: string, path: string, kind: string) => ({
            outside: [ `${ file }: ${ field } is ${ shownPath(path) }, which isn't a path inside the project` ],
            itself: [ `${ file }: ${ field } is ${ shownPath(path) }, which is the project itself, not a ${ kind } inside it` ],
            none: [],
        })[projectPathProblem(path) ?? 'none'];
        return [
            ...(definition.replacements ?? []).flatMap((replacement, index) => [
                ...(replacement.text === '' ? [ `${ file }: replacements[${ index }].text is empty, which would match everywhere` ] : []),
                ...pathProblem(`replacements[${ index }].file`, replacement.file, 'file'),
            ]),
            ...Object.entries(definition.directories ?? {}).flatMap(([ variable, path ]) => {
                if (! isVariableName(variable)) {
                    return [ `${ file }: directories.${ variable } isn't an environment variable's name: letters, digits and _, not starting with a digit` ];
                }
                if (isReservedVariable(variable)) {
                    return [ `${ file }: directories.${ variable } names ${ variable }, which the harness, its checks or the agents rely on` ];
                }
                return pathProblem(`directories.${ variable }`, path, 'directory');
            }),
            // a run's diff leaves them out, so one that's the project itself, or leads out of it, would leave out everything, or nothing
            ...(definition.ignored ?? []).flatMap((path, index) => pathProblem(`ignored[${ index }]`, path, 'path')),
        ];
    }

    readonly name: string;
    /** Its path in the specs directory, as problems name it */
    readonly shown: string;
    readonly definition: ProjectDefinition;
    /** The directory copied over the template, when there is one */
    readonly fixture: string | undefined;
    private knownFiles: string[] | undefined;

    private constructor(name: string, shown: string, definition: ProjectDefinition, fixture: string | undefined) {
        this.name = name;
        this.shown = shown;
        this.definition = definition;
        this.fixture = fixture;
    }

    /**
     * Why `path`, a path inside the project, can't be one a run leaves as it started, or undefined when it can: a run's
     * changes leave it out, or leave out something inside it, or the project doesn't have it, after its fixture and
     * replacements, which is all validate can know of it, since it has no template: a file only the template has, which
     * no replacement changes, is refused.
     * A replacement's file is one the template has.
     */
    unchangedProblem(path: string): string | undefined {
        const wanted = posix.normalize(path).replace(/\/$/, '');
        const exclusions = exclusionsOf(this.definition);
        const left = exclusions.find(each => isUnder(wanted, each));
        if (left !== undefined) {
            return left === wanted ? "a run's changes leave out" : `is under ${ left }, which a run's changes leave out`;
        }
        const inside = exclusions.filter(each => isUnder(each, wanted));
        if (inside.length > 0) {
            return `contains ${ inside.join(', ') }, which a run's changes leave out, so a change to them would go unnoticed: name the paths you mean instead`;
        }
        const has = this.known().some(each => each === wanted || each.startsWith(`${ wanted }/`));
        return has ? undefined : `the ${ this.name } project doesn't have, after its fixture and replacements`;
    }

    /** The files validate knows the project has: its fixture's, and the files its replacements change, which the template has; listed once */
    private known(): string[] {
        this.knownFiles ??= [ ...(this.fixture ? filesUnder(this.fixture) : []), ...(this.definition.replacements ?? []).map(replacement => posix.normalize(replacement.file)) ];
        return this.knownFiles;
    }

    /**
     * `content`, the file at `file` in the project, with the replacements of that file made, each wherever its text
     * is, with the local API server's URLs filled in. They're made in order, so each sees what the one before it
     * wrote. The text each puts in goes in as it is: it's given as a callback, so that `$&`, `$$`, `` $` `` and `$'`
     * stand for themselves rather than for the text replaced or what surrounds it. It refuses a file without a
     * replacement's text, which would leave the project as the template has it, such as calling a public API.
     */
    replaced(file: string, content: string, urls: ApiServerUrls): string {
        return (this.definition.replacements ?? []).reduce((replaced, { file: path, text, with: replacement }, index) => {
            if (path !== file) {
                return replaced;
            }
            if (! replaced.includes(text)) {
                throw new Error(`${ this.shown }/project.json: replacements[${ index }]'s text, ${ text }, isn't in ${ file }`);
            }
            return replaced.replaceAll(text, () => fillInUrls(replacement, urls));
        }, content);
    }
}

const CASE_ENTRIES: Entries = { 'prompt.md': 'file', 'case.json': 'file', expected: 'directory' };

const TOP_LEVEL = [ 'cases', 'rules', 'projects' ] as const;

/**
 * Every symbolic link under `cases/`, `projects/` and `rules/`, each as a problem naming its path, hidden ones
 * included. The harness copies and reads those trees, and writes over them, outside the checks' sandbox, so a link in
 * one could read or write a file outside the specs directory: a case's reference and a project's fixture are
 * copied into a working copy. Refusing them keeps the trees to real files and directories, whatever a link points at,
 * or is called.
 */
function linkProblems(directory: string): string[] {
    // a hidden entry is checked like any other: the copies the harness makes keep a link whatever it's called.
    // There's no .git to skip: Specs.read refuses one before it gets here
    const tops = TOP_LEVEL.filter(top => isDirectory(join(directory, top)));
    return fg.sync(tops.map(top => `${ top }/**`), { ...WALK, cwd: directory, onlyFiles: false, objectMode: true })
        .filter(entry => entry.dirent.isSymbolicLink())
        .map(entry => `${ entry.path } is a symbolic link, which a specs directory may not have`)
        .sort();
}

/**
 * Every .git under `cases/`, `projects/` and `rules/`, a directory or a file, in any case, hidden or not, each as a
 * problem naming its path. git takes one for a repository's, and the harness runs git in those trees, outside the
 * checks' sandbox, so a repository's configuration there could name a command for it to run. One beside them is the
 * specs directory's own clone, which the harness doesn't run git in.
 */
function gitEntryProblems(directory: string): string[] {
    // a link isn't followed, which linkProblems refuses where it matters
    return TOP_LEVEL.flatMap(top => isDirectory(join(directory, top)) ? gitEntriesUnder(join(directory, top)).map(path => gitEntryProblem(`${ top }/${ path }`)) : []).sort();
}

/** A specs directory, with everything wrong with it. */
export class Specs {

    /**
     * Reads the specs in `directory`; `diff` gives the added lines of the rules' directory examples. Specs with a .git
     * in them are read no further, so nothing in them is read, diffed or checked, and that's their only problem.
     */
    static read(directory: string, diff: DirectoryDiff): Specs {
        const repositories = gitEntryProblems(directory);
        if (repositories.length > 0) {
            return new Specs(directory, new Map(), new Map(), new Map(), repositories, diff);
        }
        const problems: string[] = TOP_LEVEL
            .filter(name => ! isDirectory(join(directory, name)))
            .map(name => `${ name }/ is missing: a specs directory has cases/, rules/ and projects/`);

        const names = (top: typeof TOP_LEVEL[number]) => {
            const location = join(directory, top);
            return isDirectory(location) ? readdirSync(location).filter(name => ! name.startsWith('.') && isDirectory(join(location, name))) : [];
        };
        const each = <T>(top: typeof TOP_LEVEL[number], what: string, read: (location: string, name: string, shown: string) => T | undefined): Map<string, T> => {
            const location = join(directory, top);
            const entries = isDirectory(location) ? readdirSync(location).filter(name => ! name.startsWith('.')).sort() : [];
            return new Map(entries.flatMap(name => {
                if (! isDirectory(join(location, name))) {
                    problems.push(`${ top }/${ name } isn't ${ what }: ${ top }/ holds a directory for each`);
                    return [];
                }
                const read_ = read(join(location, name), name, `${ top }/${ name }`);
                return read_ === undefined ? [] : [ [ name, read_ ] as const ];
            }));
        };
        const cases = each('cases', 'a case', (location, name, shown) => Case.read(location, name, shown, problems));
        const projects = each('projects', 'a project', (location, name, shown) => Project.read(location, name, shown, problems));
        const rules = each('rules', 'a rule', (location, name, shown) => {
            const rule = Rule.read(location, name, shown);
            problems.push(...rule.problems);
            return rule;
        });
        problems.push(...[ ...cases.values() ].flatMap(each => each.referenceProblems(new Set(names('projects')), new Set(names('rules')))));
        problems.push(...[ ...cases.values() ].flatMap(each => {
            const project = projects.get(each.definition.project);
            return project ? each.unchangedProblems(project) : [];
        }));
        problems.push(...linkProblems(directory));
        return new Specs(directory, cases, projects, rules, problems, diff);
    }

    readonly directory: string;
    readonly cases: ReadonlyMap<string, Case>;
    readonly projects: ReadonlyMap<string, Project>;
    readonly rules: ReadonlyMap<string, Rule>;
    private readonly problems: readonly string[];
    private readonly diff: DirectoryDiff;

    private constructor(directory: string, cases: ReadonlyMap<string, Case>, projects: ReadonlyMap<string, Project>, rules: ReadonlyMap<string, Rule>, problems: readonly string[], diff: DirectoryDiff) {
        this.directory = directory;
        this.cases = cases;
        this.projects = projects;
        this.rules = rules;
        this.problems = problems;
        this.diff = diff;
    }

    /**
     * The hash of each case's request, by `hashOf`'s hashes of what makes it: its prompt, its definition, which names
     * the skill files it needs, its reference solution and its starting project. Two results whose cases have the same
     * request hash were made from the same request.
     */
    requestHashes(hashOf: (path: string) => string): Record<string, string> {
        return Object.fromEntries([ ...this.cases.values() ].map(each => {
            const directory = join(this.directory, 'cases', each.name);
            const parts = [
                `prompt.md ${ hashOf(join(directory, 'prompt.md')) }`,
                `case.json ${ hashOf(join(directory, 'case.json')) }`,
                `expected ${ hashOf(each.expected) }`,
                `project ${ hashOf(join(this.directory, 'projects', each.definition.project)) }`,
            ];
            return [ each.name, `sha256:${ createHash('sha256').update(`${ parts.join('\n') }\n`).digest('hex') }` ];
        }));
    }

    /**
     * Everything that's wrong with the specs, each with its file: their layout and their files' fields; what the cases
     * name that isn't there; the reference solutions' markers; and every example a pattern rule gives another verdict
     * than its directory says. None means the specs can be used.
     */
    validate(): string[] {
        return [
            ...this.problems,
            ...[ ...this.rules.values() ].flatMap(rule => rule.exampleProblems(this.diff)),
        ];
    }
}

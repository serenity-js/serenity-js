// The reference solutions of a specs directory's cases, and the check that each one works: in its case's starting
// project, the template's project with the project's fixture and replacements, tsc and npm test pass; and with its
// expected value made wrong, as its one `// wrong:` marker says, tsc still passes, and npm test fails. A case without a
// marker is only checked to pass, as the control is. references.ts finds their markers, and makes them wrong.
import { join } from 'node:path';

import { type ApiServerUrls, fillInUrls } from './api-server.ts';
import type { Filesystem } from './filesystem.ts';
import type { CommandResult } from './outcome.ts';
import { madeWrong, markersIn } from './references.ts';
import type { SourceFile } from './rules.ts';
import type { Case, Project } from './specs.ts';
import type { Work } from './work.ts';
import { RefusedPath, type WorkingCopy, type WorkingCopyPaths } from './working-copy-paths.ts';

/** What one of the checks did: its exit code, what it printed, and whether it ran under the checks' sandbox */
export type CheckResult = Pick<CommandResult, 'exitCode' | 'log' | 'sandboxed'>;

/**
 * tsc or npm test, in `cwd`, logged to `logFile`, with the project's `directories` in its environment, and the sandbox
 * opening `realDirectory`, when it's given, as cwd's real path, rather than resolving cwd again
 */
export type CheckCommand = (
    command: string,
    args: string[],
    options: { cwd: string, logFile: string, timeoutMinutes: number, directories: Record<string, string>, realDirectory?: string },
) => CheckResult;

/**
 * A directory the project's code reads and writes, in a working copy: the path as `project.json` names it, and the
 * path it resolves to through the working copy's links, which `WorkingCopy` has checked stays inside.
 */
export class ProjectDirectory {

    static of(named: string, resolved: string): ProjectDirectory {
        return new ProjectDirectory(named, resolved);
    }

    /** As `project.json` names it, in the working copy: the path the project's code is given */
    readonly named: string;
    /** Where it leads through the working copy's links, which is what holds its files */
    readonly resolved: string;

    private constructor(named: string, resolved: string) {
        this.named = named;
        this.resolved = resolved;
    }

    /**
     * Empties it, with `remove`: first what it holds, so nothing an earlier npm test left is anywhere in the working
     * copy, and then the entry as named, so that a link that pointed at those files is removed with them, rather than
     * left dangling, which would stop the project's tests making the directory again.
     */
    emptyWith(remove: (path: string) => void): void {
        remove(this.resolved);
        remove(this.named);
    }
}

/** Lays a specs directory's project over its template: its fixture, then its replacements. */
export class CaseProjects {

    private readonly filesystem: Pick<Filesystem, 'copy' | 'readFile' | 'writeFile' | 'entriesUnder'>;
    private readonly paths: WorkingCopyPaths;

    constructor({ filesystem, paths }: { filesystem: Pick<Filesystem, 'copy' | 'readFile' | 'writeFile' | 'entriesUnder'>, paths: WorkingCopyPaths }) {
        this.filesystem = filesystem;
        this.paths = paths;
    }

    /** The working copy at `directory`, with its real path resolved now, before any sandboxed command runs */
    at(directory: string): WorkingCopy {
        return this.paths.of(directory);
    }

    /**
     * Copies the project's fixture over the working copy, which holds its template, then makes its replacements, with
     * the local API server's URLs filled in. Before it writes anything, it refuses a path of the project's, or a file
     * of its fixture, that leads outside the working copy, through the template's links or its own. It refuses a
     * replacement whose file, or text, isn't there.
     */
    layOver(workingCopy: WorkingCopy, project: Project, urls: ApiServerUrls): void {
        const file = `${ project.shown }/project.json`;
        // each file the replacements change, by the first replacement that names it
        const replaced: Array<[ string, number ]> = [];
        for (const [ index, { file: path } ] of (project.definition.replacements ?? []).entries()) {
            if (! replaced.some(([ known ]) => known === path)) {
                replaced.push([ path, index ]);
            }
        }
        const resolved = () => replaced.map(([ path, index ]) => ({
            path,
            location: workingCopy.inside(path, why => `${ file }: replacements[${ index }].file is ${ path }, which ${ why }`),
        }));
        resolved();
        this.directoriesIn(workingCopy, project);
        if (project.fixture) {
            for (const entry of this.filesystem.entriesUnder(project.fixture)) {
                this.fileIn(workingCopy, entry, `${ project.shown }/fixture/${ entry }`);
            }
            this.filesystem.copy(project.fixture, workingCopy.root);
        }
        // resolved again, since the fixture may have put a link where a replacement's file is
        for (const { path, location } of resolved()) {
            const content = this.filesystem.readFile(location);
            if (content === undefined) {
                throw new Error(`${ file }: replacements name ${ path }, which the project doesn't have`);
            }
            this.filesystem.writeFile(location, project.replaced(path, content, urls));
        }
    }

    /**
     * The project's directories in the working copy, to empty, each as the project names it and as it resolves through
     * the working copy's links; it throws when one leads outside the working copy, or to it
     */
    directoriesIn(workingCopy: WorkingCopy, project: Project): ProjectDirectory[] {
        return Object.entries(project.definition.directories ?? {}).map(([ variable, path ]) => ProjectDirectory.of(
            workingCopy.named(path),
            workingCopy.inside(path, why => `${ project.shown }/project.json: directories.${ variable } is ${ path }, which ${ why }`),
        ));
    }

    /** `path` in the working copy, resolved through its links, to write `shown`, the file it comes from, to; it throws when it leads outside */
    fileIn(workingCopy: WorkingCopy, path: string, shown: string): string {
        return workingCopy.inside(path, why => `${ shown } ${ why }`);
    }
}

/** How a case's reference did: it passes, and fails with its expected value made wrong, or passes, having none; or what failed. */
export class CaseReferenceCheck {

    static passed(name: string, { madeWrong }: { madeWrong: boolean }): CaseReferenceCheck {
        return new CaseReferenceCheck(name, true, madeWrong, undefined);
    }

    static failed(name: string, problem: string): CaseReferenceCheck {
        return new CaseReferenceCheck(name, false, false, problem);
    }

    readonly name: string;
    readonly ok: boolean;
    /** Whether it was also checked with its expected value made wrong */
    readonly madeWrong: boolean;
    readonly problem: string | undefined;

    private constructor(name: string, ok: boolean, madeWrong: boolean, problem: string | undefined) {
        this.name = name;
        this.ok = ok;
        this.madeWrong = madeWrong;
        this.problem = problem;
    }

    /** One line, as check-references prints it */
    toString(): string {
        if (! this.ok) {
            return `${ this.name }: FAILED: ${ this.problem }`;
        }
        return this.madeWrong
            ? `${ this.name }: ok: passes, and fails with its expected value made wrong`
            : `${ this.name }: ok: passes; it has no expected value to make wrong`;
    }

    toJSON(): { case: string, ok: boolean, madeWrong: boolean, problem?: string } {
        return { case: this.name, ok: this.ok, madeWrong: this.madeWrong, ...(this.problem === undefined ? {} : { problem: this.problem }) };
    }
}

/** What check-references writes, in `<out>/check-references/`: each case's logs, in `cases/<case>/`, and the lockfile saved for a resume. The only code that knows their layout. */
export class ReferenceResults {

    static in(out: string): ReferenceResults {
        return new ReferenceResults(join(out, 'check-references'));
    }

    readonly directory: string;

    private constructor(directory: string) {
        this.directory = directory;
    }

    /** The lockfile npm generated the first time the project was prepared for this --out, which a resume installs */
    get savedLockfile(): string {
        return join(this.directory, 'package-lock.json');
    }

    /** Where a case's logs go: its tsc and npm test logs, in cases/<case>/, so that no case's name clashes with the lockfile */
    referenceLogs(name: string): string {
        return join(this.directory, 'cases', name);
    }

    /** The log of the local API server a case's check starts */
    referenceServerLog(name: string): string {
        return join(this.referenceLogs(name), 'server.jsonl');
    }
}

/** What CaseReferenceChecks works with. */
export interface CaseReferenceChecksDependencies {
    projects: CaseProjects;
    filesystem: Pick<Filesystem, 'remove' | 'makeDirectory' | 'writeFile'>;
    /** Copies the template's project, with its node_modules, links and all */
    copyProject: (from: string, to: string) => void;
    /** The files of a case's expected/, by their paths in it */
    filesIn: (directory: string) => SourceFile[];
    /** Runs tsc and npm test, sandboxed as the evaluation's checks are */
    command: CheckCommand;
    /** Where each case's working copy goes: `<work>/references/<case>` */
    work: Pick<Work, 'reference'>;
    /** Where each case's logs go */
    results: Pick<ReferenceResults, 'referenceLogs'>;
    testTimeoutMinutes: number;
}

/** Checks the references of a specs directory's cases, each in a working copy of its own. */
export class CaseReferenceChecks {

    private readonly dependencies: CaseReferenceChecksDependencies;

    constructor(dependencies: CaseReferenceChecksDependencies) {
        this.dependencies = dependencies;
    }

    /**
     * Checks the case's reference, in a copy of `template`, the template's project with the packages installed, with
     * `project` laid over it, and the reference over that, with `urls` filled in.
     */
    async check(found: Case, project: Project, template: string, urls: ApiServerUrls): Promise<CaseReferenceCheck> {
        const { projects, filesystem, copyProject, filesIn, work, results } = this.dependencies;
        const logs = results.referenceLogs(found.name);
        const log = (name: string) => join(logs, name);

        const files = new Map(filesIn(found.expected).map(file => [ file.path, fillInUrls(file.content, urls) ]));
        let wrong: Map<string, string> | undefined;
        try {
            wrong = markersIn(files).length === 0 ? undefined : madeWrong(files);
        }
        catch (error) {
            return CaseReferenceCheck.failed(found.name, (error as Error).message);
        }

        const directory = work.reference(found.name);
        filesystem.remove(directory);
        filesystem.makeDirectory(logs);
        for (const name of [ 'tsc.log', 'test.log', 'tsc.wrong.log', 'test.wrong.log' ]) {
            filesystem.remove(log(name));
        }
        copyProject(template, directory);
        const workingCopy = projects.at(directory);
        try {
            projects.layOver(workingCopy, project, urls);
        }
        catch (error) {
            if (error instanceof RefusedPath) {
                return CaseReferenceCheck.failed(found.name, error.message);
            }
            return CaseReferenceCheck.failed(found.name, (error as Error).message);
        }
        try {
            return this.checked(found, project, workingCopy, files, wrong, log);
        }
        catch (error) {
            if (error instanceof RefusedPath) {
                return CaseReferenceCheck.failed(found.name, error.message);
            }
            throw error;
        }
    }

    /** The reference written over the working copy, checked, and checked again with its expected value made wrong, if it has one */
    private checked(found: Case, project: Project, workingCopy: WorkingCopy, files: ReadonlyMap<string, string>, wrong: ReadonlyMap<string, string> | undefined, log: (name: string) => string): CaseReferenceCheck {
        this.write(workingCopy, found, files);

        const right = this.checks(workingCopy, project, log, '');
        if (right.tsc !== 0) {
            return CaseReferenceCheck.failed(found.name, `tsc fails, see ${ log('tsc.log') }`);
        }
        if (right.test !== 0) {
            return CaseReferenceCheck.failed(found.name, `npm test fails, see ${ log('test.log') }`);
        }
        if (! wrong) {
            return CaseReferenceCheck.passed(found.name, { madeWrong: false });
        }

        this.write(workingCopy, found, wrong);
        const madeWrongChecks = this.checks(workingCopy, project, log, '.wrong');
        if (madeWrongChecks.tsc !== 0) {
            return CaseReferenceCheck.failed(found.name, `tsc fails with its expected value made wrong, see ${ log('tsc.wrong.log') }`);
        }
        if (madeWrongChecks.test === 0) {
            return CaseReferenceCheck.failed(found.name, `npm test still passes with its expected value made wrong, see ${ log('test.wrong.log') }`);
        }
        return CaseReferenceCheck.passed(found.name, { madeWrong: true });
    }

    /** Writes the reference's files, refusing, before it writes any, one that leads outside the working copy through a link */
    private write(workingCopy: WorkingCopy, found: Case, files: ReadonlyMap<string, string>): void {
        const { projects, filesystem } = this.dependencies;
        const locations = [ ...files ].map(([ path, content ]) => ({ location: projects.fileIn(workingCopy, path, `${ found.shown }/expected/${ path }`), content }));
        for (const { location, content } of locations) {
            filesystem.writeFile(location, content);
        }
    }

    /**
     * tsc, then npm test when tsc passes, with the project's directories emptied first, so that a file an earlier
     * npm test left can't make a scenario pass
     */
    private checks(workingCopy: WorkingCopy, project: Project, log: (name: string) => string, suffix: string): { tsc: number, test: number | undefined } {
        const { command, filesystem, projects, testTimeoutMinutes } = this.dependencies;
        const directories = project.definition.directories ?? {};
        // resolved each time, since an npm test may have put a link where one was
        for (const directory of projects.directoriesIn(workingCopy, project)) {
            directory.emptyWith(path => filesystem.remove(path));
        }
        const options = (name: string) => ({ cwd: workingCopy.root, logFile: log(`${ name }${ suffix }.log`), timeoutMinutes: testTimeoutMinutes, directories });
        const tsc = command('npx', [ 'tsc', '--noEmit' ], options('tsc')).exitCode;
        return { tsc, test: tsc === 0 ? command('npm', [ 'test' ], options('test')).exitCode : undefined };
    }
}

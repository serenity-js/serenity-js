// Builds what the references are checked in, and what the runs are to start from: tarballs of the Serenity/JS
// packages, and a copy of the Mocha template that installs them, with the skills linked for Kiro and Copilot as
// `npx skills` links them.
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

import { adapterOf, AGENTS } from './agents/index.ts';
import { run as runToCompletion } from './child-processes.ts';
import { evalRoot } from './config.ts';
import { basicsOf, networkOf } from './run-environment.ts';
import { type ProjectName, Work } from './work.ts';

/** The packages that ship skills, which a project without skills gets repacked without them. */
export const PACKAGES_WITH_SKILLS = [ 'core', 'mocha' ] as const;

/** The skills/ directories the packages that ship skills have in `root`, the monorepo, those it has */
export function shippedSkillDirectories(root: string): string[] {
    return PACKAGES_WITH_SKILLS.map(pkg => join(root, 'packages', pkg, 'skills')).filter(directory => existsSync(directory));
}

/** The skills CLI, pinned, so every project is linked the same way. */
export const SKILLS_CLI = 'skills@1.8.1';

/**
 * How a user links the skills of their dependencies for every agent, with `npx skills`, and the directories it links
 * them into, as each agent's adapter, in agents/, says.
 */
export const SKILLS_SYNC = [ 'experimental_sync', '-y', '-a', ...AGENTS.map(agent => adapterOf(agent).skills.cliAgent) ];
export const AGENT_SKILL_DIRECTORIES = AGENTS.map(agent => adapterOf(agent).skills.directory);

interface Manifest {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    overrides?: Record<string, string>;
    [key: string]: unknown;
}

const posix = (path: string) => path.split(sep).join('/');

/**
 * Runs one of the commands that prepare a project, such as npm, npx, git and tar, with the basics of the harness's
 * environment and how it reaches the network, but none of the credentials it holds: npm runs the install scripts of
 * the project's dependencies, and npx runs the skills CLI, so neither gets the agents' credentials, or any other the
 * user has exported. They run as the user, though, with the user's HOME, so they can read the user's files.
 */
function run(command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv = {}): string {
    return runToCompletion(command, args, { cwd, env: { ...basicsOf(process.env), ...networkOf(process.env), ...env }, stdio: [ 'ignore', 'pipe', 'pipe' ] });
}

// ---------------------------------------------------------------------------------------------------------------------
// The package manifest

/**
 * The template's manifest with its Serenity/JS dependencies pointing at the tarballs. The tarballs' own dependencies on
 * each other are `workspace:*`, which `npm pack` leaves as they are, so `overrides` points those at the tarballs too,
 * and points a package the template only needs through another, which it doesn't list, at its tarball.
 */
export function withTarballs(manifest: Manifest, tarballs: Record<string, string>): Manifest {
    const specifiers = Object.fromEntries(Object.entries(tarballs).map(([ name, path ]) => [ name, `file:${ posix(path) }` ]));
    const pointAtTarballs = (dependencies: Record<string, string> | undefined) => dependencies && Object.fromEntries(
        Object.entries(dependencies).map(([ name, version ]) => [ name, specifiers[name] ?? version ]));

    return {
        ...manifest,
        dependencies: pointAtTarballs(manifest.dependencies),
        ...(manifest.devDependencies ? { devDependencies: pointAtTarballs(manifest.devDependencies) } : {}),
        overrides: { ...manifest.overrides, ...specifiers },
    };
}

// ---------------------------------------------------------------------------------------------------------------------
// Checks

/** Every directory in `nodeModules` that holds the package `name`, relative to the project. */
export function copiesOf(nodeModules: string, name: string): string[] {
    const project = join(nodeModules, '..');
    const found: string[] = [];
    const visit = (directory: string) => {
        for (const entry of readdirSync(directory, { withFileTypes: true })) {
            if (! entry.isDirectory() || entry.name === '.bin') {
                continue;
            }
            const path = join(directory, entry.name);
            if (entry.name.startsWith('@')) {
                visit(path);
                continue;
            }
            const scoped = basename(directory).startsWith('@') ? `${ basename(directory) }/${ entry.name }` : entry.name;
            if (scoped === name && existsSync(join(path, 'package.json'))) {
                found.push(posix(relative(project, path)));
            }
            if (existsSync(join(path, 'node_modules'))) {
                visit(join(path, 'node_modules'));
            }
        }
    };
    visit(nodeModules);
    return found.sort();
}

function filesUnder(directory: string): string[] {
    return readdirSync(directory, { recursive: true, withFileTypes: true })
        .filter(entry => entry.isFile())
        .map(entry => posix(relative(directory, join(entry.parentPath, entry.name))))
        .sort();
}

function skillNamesIn(directory: string): string[] {
    return existsSync(directory)
        ? readdirSync(directory).filter(name => name.startsWith('serenity-js-')).sort()
        : [];
}

/**
 * Whether the agents' skill directories in a project link exactly the skills the packages ship, with their files.
 * `skillDirectories` are the packages' directories of skills, one per package; none for a project without skills.
 */
export function problemsWithLinkedSkills(project: string, skillDirectories: string[]): string[] {
    const sources = new Map(skillDirectories.flatMap(directory => skillNamesIn(directory).map(name => [ name, join(directory, name) ])));
    const expected = [ ...sources.keys() ].sort();

    return AGENT_SKILL_DIRECTORIES.flatMap(directory => {
        const linked = skillNamesIn(join(project, directory));
        if (linked.join() !== expected.join()) {
            const shipped = expected.length > 0 ? `the packages ship ${ expected.join(', ') }` : 'the packages were installed without their skills';
            return [ `${ directory }: links ${ linked.join(', ') || 'nothing' }, but ${ shipped }` ];
        }
        return linked.flatMap(name => {
            const installed = realpathSync(join(project, directory, name));
            const source = sources.get(name)!;
            const files = [ ...new Set([ ...filesUnder(installed), ...filesUnder(source) ]) ].sort();
            const different = files.find(file =>
                ! existsSync(join(installed, file)) || ! existsSync(join(source, file))
                || readFileSync(join(installed, file), 'utf8') !== readFileSync(join(source, file), 'utf8'));
            return different ? [ `${ directory }/${ name }: ${ different } differs from the package's` ] : [];
        });
    });
}

const ESCAPES: Record<string, number> = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13, '"': 34, '\\': 92 };

/**
 * A path as `git diff` names it: as it is, or in quotes, with C's escapes, when it has a quote, a backslash or a control
 * character, or a non-ASCII one without core.quotePath=false, such as `"b/caf\303\251.ts"` for `b/café.ts`.
 */
function unquoted(path: string): string {
    if (! path.startsWith('"')) {
        return path;
    }
    const bytes: number[] = [];
    for (let index = 1; index < path.length - 1; index++) {
        if (path[index] !== '\\') {
            const character = String.fromCodePoint(path.codePointAt(index)!);
            bytes.push(...Buffer.from(character));
            index += character.length - 1;
        }
        else if (/[0-7]{3}/.test(path.slice(index + 1, index + 4))) {
            bytes.push(Number.parseInt(path.slice(index + 1, index + 4), 8));
            index += 3;
        }
        else {
            bytes.push(ESCAPES[path[++index]] ?? path.charCodeAt(index));
        }
    }
    return Buffer.from(bytes).toString('utf8');
}

/**
 * The lines each file gained, from `git diff`, with or without context, by the 1-based line numbers of the new file. A
 * hunk's lines are as many as its header counts, so a line of a file's, such as one whose text is `++ b/<path>`, which
 * the diff shows as `+++ b/<path>`, is taken for the added line it is, not for another file's header: what a run's
 * agent wrote doesn't decide which file the lines after it are in.
 */
export function addedLinesOf(diff: string): Map<string, Set<number>> {
    const added = new Map<string, Set<number>>();
    let file: string | undefined;
    let line = 0;
    // the lines of the hunk still to come, of the old file and of the new; a header is read only outside a hunk
    let old = 0;
    let gained = 0;
    for (const text of diff.split('\n')) {
        if (old === 0 && gained === 0) {
            if (text.startsWith('+++ ')) {
                // git ends the line with a tab when the path has a space
                file = text === '+++ /dev/null' ? undefined : unquoted(text.slice(4).replace(/\t$/, '')).replace(/^b\//, '');
                continue;
            }
            const hunk = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(text);
            if (hunk) {
                [ old, line, gained ] = [ Number(hunk[1] ?? 1), Number(hunk[2]), Number(hunk[3] ?? 1) ];
            }
            continue;
        }
        if (text.startsWith('+')) {
            if (file) {
                added.set(file, (added.get(file) ?? new Set()).add(line));
            }
            line++;
            gained--;
        }
        else if (text.startsWith('-')) {
            old--;
        }
        // a line of context, in a diff with context, as a run's diff.patch has, is in both files
        else if (text.startsWith(' ')) {
            line++;
            old--;
            gained--;
        }
    }
    return added;
}

// ---------------------------------------------------------------------------------------------------------------------
// Building the fixtures

export interface Packed {
    /** The tarball of each package, by name, e.g. `@serenity-js/core` */
    tarballs: Record<string, string>;
}

const SERENITY_JS = '@serenity-js/';

/** The Serenity/JS packages `harness` depends on, as its package.json names them, which it packs those a template needs of */
export function harnessPackages(harness: string = evalRoot): string[] {
    const own = JSON.parse(readFileSync(join(harness, 'package.json'), 'utf8')) as Manifest;
    return Object.keys({ ...own.dependencies, ...own.devDependencies }).filter(name => name.startsWith(SERENITY_JS)).sort();
}

/**
 * The directory of each Serenity/JS package `template`, a template's manifest, needs, by name: those it depends on, and
 * those they need in turn, by their dependencies and the peer dependencies they don't mark optional, as `harness`'s
 * own dependencies resolve them, in its node_modules, to the monorepo's packages/. It refuses a package the harness
 * doesn't depend on, naming it and what needs it, so that no package the template needs comes from the registry.
 */
export function packagesNeededBy(template: Manifest, harness: string): Record<string, string> {
    const harnessManifest = join(harness, 'package.json');
    // the harness is integration/skill-evaluator/, so the monorepo's packages are two directories up
    const packages = join(harness, '..', '..', 'packages');
    const packagesRoot = existsSync(packages) ? realpathSync(packages) : resolve(packages);
    const dependsOn = new Set(harnessPackages(harness));
    const serenityJsOf = (dependencies: Record<string, unknown> | undefined) => Object.keys(dependencies ?? {}).filter(name => name.startsWith(SERENITY_JS));

    const found = new Map<string, string>();
    const toVisit = [ ...new Set([ ...serenityJsOf(template.dependencies), ...serenityJsOf(template.devDependencies) ]) ].map(name => ({ name, neededBy: 'the template' }));
    while (toVisit.length > 0) {
        const { name, neededBy } = toVisit.shift()!;
        if (found.has(name)) {
            continue;
        }
        if (! dependsOn.has(name)) {
            throw new Error(`${ neededBy } needs ${ name }, which ${ harnessManifest } doesn't depend on: add it to its devDependencies, as "workspace:*"`);
        }
        const installed = join(harness, 'node_modules', ...name.split('/'));
        if (! existsSync(join(installed, 'package.json'))) {
            throw new Error(`${ name } isn't installed in ${ join(harness, 'node_modules') }: run pnpm install in the monorepo's root`);
        }
        const directory = realpathSync(installed);
        const inPackages = relative(packagesRoot, directory);
        if (inPackages === '' || inPackages.startsWith('..') || isAbsolute(inPackages)) {
            throw new Error(`${ name } resolves to ${ directory }, which isn't one of the monorepo's packages, in ${ packagesRoot }: depend on it as "workspace:*"`);
        }
        found.set(name, directory);
        const manifest = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')) as Manifest & { peerDependencies?: Record<string, string>, peerDependenciesMeta?: Record<string, { optional?: boolean }> };
        const requiredPeers = serenityJsOf(manifest.peerDependencies).filter(peer => manifest.peerDependenciesMeta?.[peer]?.optional !== true);
        toVisit.push(...[ ...serenityJsOf(manifest.dependencies), ...requiredPeers ].map(needed => ({ name: needed, neededBy: name })));
    }
    return Object.fromEntries([ ...found ].sort(([ a ], [ b ]) => a.localeCompare(b)));
}

/**
 * `npm pack`s every Serenity/JS package the template needs, at its commit, as `harness`'s own dependencies resolve
 * them, so the packages are those of the monorepo the harness is part of, compiled.
 */
export function packPackages(template: { directory: string, commit: string }, out: string, harness: string = evalRoot): Packed {
    let manifest: Manifest;
    try {
        manifest = JSON.parse(run('git', [ 'show', `${ template.commit }:package.json` ], template.directory)) as Manifest;
    }
    catch (error) {
        throw new Error(`the package.json of ${ template.directory }, at ${ template.commit }, isn't JSON: ${ (error as Error).message }`, { cause: error });
    }
    const packages = packagesNeededBy(manifest, harness);
    const destination = new Work(out).tarballs('packed');
    rmSync(destination, { recursive: true, force: true });
    mkdirSync(destination, { recursive: true });
    const tarballs = Object.fromEntries(Object.entries(packages).map(([ name, directory ]) => {
        if (! existsSync(join(directory, 'lib'))) {
            throw new Error(`${ directory } has no lib/: compile the packages first, with make COMPILE_SCOPE=libs compile in the monorepo's root`);
        }
        // without the package's scripts, such as a prepack that builds it: it's packed as it's compiled
        const [ { filename } ] = JSON.parse(run('npm', [ 'pack', '--json', '--ignore-scripts', '--pack-destination', destination ], directory)) as Array<{ filename: string }>;
        return [ name, join(destination, filename) ];
    }));
    return { tarballs };
}

/**
 * The packed tarballs, with the packages that ship skills repacked without their skills/, for a project without
 * skills, such as the one the references are checked in, in `<work>/tarballs/without-skills/`.
 */
export function withoutSkills(packed: Packed, out: string): Record<string, string> {
    const destination = new Work(out).tarballs('without-skills');
    rmSync(destination, { recursive: true, force: true });
    mkdirSync(destination, { recursive: true });

    return Object.fromEntries(Object.entries(packed.tarballs).map(([ name, tarball ]) => {
        const target = join(destination, basename(tarball));
        if (! (PACKAGES_WITH_SKILLS as readonly string[]).includes(name.replace('@serenity-js/', ''))) {
            cpSync(tarball, target);
            return [ name, target ];
        }
        const scratch = mkdtempSync(join(tmpdir(), 'skill-evaluator-'));
        try {
            run('tar', [ '-xzf', tarball, '-C', scratch ], scratch);
            rmSync(join(scratch, 'package', 'skills'), { recursive: true, force: true });
            // npm pack writes the same bytes for the same files, unlike tar, so a saved lockfile's integrity hashes
            // still match the tarballs on a resume
            run('npm', [ 'pack', '--ignore-scripts', '--pack-destination', destination ], join(scratch, 'package'));
        }
        finally {
            rmSync(scratch, { recursive: true, force: true });
        }
        return [ name, target ];
    }));
}

/** Refuses a template clone that doesn't have the pinned commit, and says how to get it. */
export function checkTemplateCommit(template: string, commit: string): void {
    try {
        run('git', [ 'cat-file', '-e', `${ commit }^{commit}` ], template);
    }
    catch {
        throw new Error(`${ template } doesn't have commit ${ commit }, which config.json pins: fetch it, e.g. with git fetch origin, or git fetch origin pull/<number>/head for a pull request that isn't merged yet`);
    }
}

/**
 * The lockfile of the project without skills, `lockfile` being the one npm saved for the project with skills: the same,
 * but for each of `tarballs`' packages, installed from its tarball repacked without its skills, as `[ packed,
 * repacked ]` name the two, and with the repacked one's integrity. So npm ci installs the project without skills with the
 * very third-party versions the project with skills got, and only the skills differ between the two conditions.
 */
export function lockfileWithout(lockfile: string, tarballs: Record<string, readonly [ string, string ]>): string {
    let parsed: { packages?: Record<string, Record<string, unknown>> } | null;
    try {
        parsed = JSON.parse(lockfile) as typeof parsed;
    }
    catch (error) {
        throw new Error(`the lockfile of the project with skills isn't JSON: ${ (error as Error).message }`, { cause: error });
    }
    const packages = parsed?.packages;
    if (typeof packages !== 'object' || packages === null) {
        throw new Error('the lockfile of the project with skills has no packages');
    }
    const tail = (path: string) => `${ basename(dirname(path)) }/${ basename(path) }`;
    for (const [ name, [ packed, repacked ] ] of Object.entries(tarballs)) {
        const resolved = packages[`node_modules/${ name }`]?.resolved;
        if (typeof resolved !== 'string' || ! resolved.startsWith('file:') || ! resolved.endsWith(`/${ tail(packed) }`)) {
            throw new Error(`the lockfile of the project with skills doesn't install ${ name } from its tarball, ${ basename(packed) }`);
        }
        const integrity = `sha512-${ createHash('sha512').update(readFileSync(repacked)).digest('base64') }`;
        // the packed tarball's path, however npm wrote it: relative to the project in an entry's resolved, and as the
        // manifest has it, absolute, in the project's own dependencies
        const swapped = (specifier: unknown) => typeof specifier === 'string' && specifier.startsWith('file:') && specifier.endsWith(`/${ tail(packed) }`)
            ? `${ specifier.slice(0, -tail(packed).length) }${ tail(repacked) }`
            : specifier;
        for (const entry of Object.values(packages)) {
            if (entry.resolved === resolved) {
                entry.resolved = swapped(resolved);
                entry.integrity = integrity;
            }
            for (const field of [ 'dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies' ]) {
                const dependencies = entry[field] as Record<string, unknown> | undefined;
                if (dependencies) {
                    for (const [ dependency, specifier ] of Object.entries(dependencies)) {
                        dependencies[dependency] = swapped(specifier);
                    }
                }
            }
        }
    }
    return `${ JSON.stringify(parsed, null, 2) }\n`;
}

/**
 * Installs the project's dependencies: the first time the project is prepared for an --out, resolving them with npm
 * install and saving npm's lockfile in `savedLockfile`; after that, from that lockfile, with npm ci, so a resume gets
 * the same third-party versions as the first.
 */
export function installDependencies(project: string, savedLockfile: string, npm: (command: string, args: string[], cwd: string) => string = run): void {
    const lockfile = join(project, 'package-lock.json');
    if (existsSync(savedLockfile)) {
        cpSync(savedLockfile, lockfile);
        npm('npm', [ 'ci', '--no-audit', '--no-fund' ], project);
        return;
    }
    rmSync(lockfile, { force: true });
    npm('npm', [ 'install', '--no-audit', '--no-fund' ], project);
    mkdirSync(dirname(savedLockfile), { recursive: true });
    cpSync(lockfile, savedLockfile);
}

/**
 * A copy of the template, at its commit, named `name`, with the tarballs installed, and `npx skills` run as a user runs
 * it, checked: one copy of `@serenity-js/core`, installed from its tarball, and for each agent the skills of
 * `skillDirectories` linked, file for file, and none else; none for a project of tarballs without skills.
 */
export function prepareProject(
    template: { directory: string, commit: string }, tarballs: Record<string, string>, out: string, savedLockfile: string,
    { name, skillDirectories }: { name: ProjectName, skillDirectories: readonly string[] },
): string {
    const { project, templateArchive: archive } = new Work(out).project(name);
    rmSync(project, { recursive: true, force: true });
    mkdirSync(project, { recursive: true });

    run('git', [ 'archive', '--output', archive, template.commit ], template.directory);
    run('tar', [ '-xf', archive, '-C', project ], project);
    rmSync(archive);

    const manifestPath = join(project, 'package.json');
    writeFileSync(manifestPath, `${ JSON.stringify(withTarballs(JSON.parse(readFileSync(manifestPath, 'utf8')), tarballs), null, 2) }\n`);
    installDependencies(project, savedLockfile);

    // the directories an agent's project needs before npx skills links into it, such as .kiro
    for (const needed of AGENTS.flatMap(agent => adapterOf(agent).skills.needs ?? [])) {
        mkdirSync(join(project, needed), { recursive: true });
    }
    run('npx', [ '-y', SKILLS_CLI, ...SKILLS_SYNC ], project);

    const problems = [
        ...problemsWithCore(project),
        ...problemsWithLinkedSkills(project, [ ...skillDirectories ]),
    ];
    if (problems.length > 0) {
        throw new Error(`the project ${ name } isn't set up as it needs to be:\n${ problems.map(problem => `  ${ problem }`).join('\n') }`);
    }
    return project;
}

function problemsWithCore(project: string): string[] {
    const copies = copiesOf(join(project, 'node_modules'), '@serenity-js/core');
    const lock = JSON.parse(readFileSync(join(project, 'package-lock.json'), 'utf8')) as { packages: Record<string, { resolved?: string }> };
    const resolved = lock.packages['node_modules/@serenity-js/core']?.resolved ?? '';
    return [
        ...(copies.length === 1 ? [] : [ `node_modules holds ${ copies.length } copies of @serenity-js/core: ${ copies.join(', ') }` ]),
        ...(resolved.startsWith('file:') ? [] : [ `@serenity-js/core was installed from ${ resolved || 'an unknown source' }, not from its tarball` ]),
    ];
}

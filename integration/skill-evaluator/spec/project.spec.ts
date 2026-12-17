import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { run } from '../src/child-processes.ts';
import { evalRoot, workspaceRoot } from '../src/config.ts';
import { nodeFilesystem } from '../src/filesystem.ts';
import { InstalledSkills } from '../src/installed-skills.ts';
import { addedLinesOf, AGENT_SKILL_DIRECTORIES, copiesOf, installDependencies, PACKAGES_WITH_SKILLS, packagesNeededBy, packPackages, prepareProject, problemsWithLinkedSkills, problemsWithPackages, shippedSkillDirectories, SKILLS_SYNC, withTarballs } from '../src/project.ts';
import { gitDirectoryDiff } from '../src/rules.ts';
import { Specs } from '../src/specs.ts';
import { usePnpmHome } from './pnpm-home.ts';

usePnpmHome();

describe('withTarballs', () => {

    const manifest = {
        name: 'template',
        dependencies: { '@serenity-js/core': '^3.49.0', '@serenity-js/mocha': '^3.49.0', 'mocha': '^12.0.3' },
        devDependencies: { 'typescript': '^5.9.3' },
    };
    const tarballs = { '@serenity-js/core': '/out/tarballs/1a2b3c4d/serenity-js-core-3.49.0.tgz', '@serenity-js/mocha': '/out/tarballs/1a2b3c4d/serenity-js-mocha-3.49.0.tgz' };

    it("points the template's Serenity/JS dependencies at the tarballs", () => {
        expect(withTarballs(manifest, tarballs).dependencies).toEqual({
            '@serenity-js/core': 'file:/out/tarballs/1a2b3c4d/serenity-js-core-3.49.0.tgz',
            '@serenity-js/mocha': 'file:/out/tarballs/1a2b3c4d/serenity-js-mocha-3.49.0.tgz',
            'mocha': '^12.0.3',
        });
    });

    it("adds no overrides: the tarballs' dependencies on each other are versions, as a release has them, which the template's own dependencies on the tarballs satisfy", () => {
        expect(withTarballs(manifest, tarballs)).not.toHaveProperty('overrides');
        expect(withTarballs({ ...manifest, overrides: { 'left-pad': '1.3.0' } }, tarballs).overrides).toEqual({ 'left-pad': '1.3.0' });
    });

    it('leaves a package the template does not depend on alone, whatever tarballs there are', () => {
        const pointed = withTarballs(manifest, { ...tarballs, '@serenity-js/rest': '/out/rest.tgz' });

        expect(pointed.dependencies).toEqual(withTarballs(manifest, tarballs).dependencies);
    });
});

describe('AGENT_SKILL_DIRECTORIES', () => {
    it("are where npx skills links the project's skills for Kiro and Copilot, which both read them there", () => {
        expect(AGENT_SKILL_DIRECTORIES).toEqual([ '.kiro/skills', '.agents/skills' ]);
        expect(SKILLS_SYNC).toEqual([ 'experimental_sync', '-y', '-a', 'kiro-cli', 'github-copilot' ]);
    });
});

describe('the checks of a prepared project', () => {

    let root: string;

    beforeEach(() => {
        root = mkdtempSync(join(tmpdir(), 'skill-evaluator-'));
    });
    afterEach(() => rmSync(root, { recursive: true, force: true }));

    function packageAt(path: string, name: string) {
        mkdirSync(join(root, path), { recursive: true });
        writeFileSync(join(root, path, 'package.json'), JSON.stringify({ name, version: '3.49.0' }));
    }

    describe('copiesOf', () => {
        it('finds every copy of a package in node_modules, however deeply nested', () => {
            packageAt('node_modules/@serenity-js/core', '@serenity-js/core');
            packageAt('node_modules/@serenity-js/web/node_modules/@serenity-js/core', '@serenity-js/core');
            packageAt('node_modules/@serenity-js/web', '@serenity-js/web');

            expect(copiesOf(join(root, 'node_modules'), '@serenity-js/core')).toEqual([
                'node_modules/@serenity-js/core',
                'node_modules/@serenity-js/web/node_modules/@serenity-js/core',
            ]);
        });
    });

    describe('problemsWithPackages', () => {

        const ADD_IT = ": add it to the template's dependencies, so npm installs it from the tarball the harness packed";

        const lockOf = (resolved: Record<string, string>) => writeFileSync(join(root, 'package-lock.json'), JSON.stringify({
            packages: { '': {}, ...Object.fromEntries(Object.entries(resolved).map(([ path, from ]) => [ path, { resolved: from } ])) },
        }));

        it('accepts a project that has each @serenity-js package once, installed from its tarball', () => {
            packageAt('node_modules/@serenity-js/core', '@serenity-js/core');
            packageAt('node_modules/@serenity-js/rest', '@serenity-js/rest');
            lockOf({
                'node_modules/@serenity-js/core': 'file:../tarballs/serenity-js-core-3.49.0.tgz',
                'node_modules/@serenity-js/rest': 'file:../tarballs/serenity-js-rest-3.49.0.tgz',
                'node_modules/left-pad': 'https://registry.npmjs.org/left-pad/-/left-pad-1.3.0.tgz',
            });

            expect(problemsWithPackages(root, [ '@serenity-js/core', '@serenity-js/rest' ])).toEqual([]);
        });

        it("reports a @serenity-js package npm took from the registry, which the tarballs' dependencies would do without overrides, if the template did not depend on it", () => {
            packageAt('node_modules/@serenity-js/core', '@serenity-js/core');
            packageAt('node_modules/@serenity-js/web', '@serenity-js/web');
            lockOf({
                'node_modules/@serenity-js/core': 'file:../tarballs/serenity-js-core-3.49.0.tgz',
                'node_modules/@serenity-js/web': 'https://registry.npmjs.org/@serenity-js/web/-/web-3.49.0.tgz',
            });

            expect(problemsWithPackages(root, [ '@serenity-js/core' ])).toEqual([ `@serenity-js/web was installed from https://registry.npmjs.org/@serenity-js/web/-/web-3.49.0.tgz, not from its tarball${ ADD_IT }` ]);
        });

        it('reports a second copy of a @serenity-js package, wherever it is', () => {
            packageAt('node_modules/@serenity-js/core', '@serenity-js/core');
            packageAt('node_modules/@serenity-js/web/node_modules/@serenity-js/core', '@serenity-js/core');
            packageAt('node_modules/@serenity-js/web', '@serenity-js/web');
            lockOf({
                'node_modules/@serenity-js/core': 'file:../tarballs/serenity-js-core-3.49.0.tgz',
                'node_modules/@serenity-js/web': 'file:../tarballs/serenity-js-web-3.49.0.tgz',
                'node_modules/@serenity-js/web/node_modules/@serenity-js/core': 'https://registry.npmjs.org/@serenity-js/core/-/core-3.49.0.tgz',
            });

            expect(problemsWithPackages(root, [ '@serenity-js/core', '@serenity-js/web' ])).toEqual([
                'node_modules holds 2 copies of @serenity-js/core: node_modules/@serenity-js/core, node_modules/@serenity-js/web/node_modules/@serenity-js/core',
                `@serenity-js/core was installed from https://registry.npmjs.org/@serenity-js/core/-/core-3.49.0.tgz, not from its tarball${ ADD_IT }`,
            ]);
        });

        it("reports a package that is only installed inside another's node_modules, where the template's own dependency on it would not put it", () => {
            packageAt('node_modules/@serenity-js/web/node_modules/@serenity-js/core', '@serenity-js/core');
            packageAt('node_modules/@serenity-js/web', '@serenity-js/web');
            lockOf({
                'node_modules/@serenity-js/web': 'file:../tarballs/serenity-js-web-3.49.0.tgz',
                'node_modules/@serenity-js/web/node_modules/@serenity-js/core': 'file:../tarballs/serenity-js-core-3.49.0.tgz',
            });

            expect(problemsWithPackages(root, [ '@serenity-js/core', '@serenity-js/web' ]))
                .toEqual([ 'node_modules holds @serenity-js/core only at node_modules/@serenity-js/web/node_modules/@serenity-js/core, not at node_modules/@serenity-js/core' ]);
        });

        it('reports a package that was packed but is not installed, rather than pass a project that has none of them', () => {
            packageAt('node_modules/@serenity-js/core', '@serenity-js/core');
            lockOf({ 'node_modules/@serenity-js/core': 'file:../tarballs/serenity-js-core-3.49.0.tgz' });

            expect(problemsWithPackages(root, [ '@serenity-js/core', '@serenity-js/rest' ])).toEqual([ 'node_modules holds 0 copies of @serenity-js/rest: ' ]);
            expect(problemsWithPackages(root, [])).toEqual([]);
        });
    });

    describe('problemsWithLinkedSkills', () => {

        function skill(path: string, content = '# Skill\n') {
            mkdirSync(join(root, path), { recursive: true });
            writeFileSync(join(root, path, 'SKILL.md'), content);
        }

        function link(directory: string, name: string, target: string) {
            mkdirSync(join(root, directory), { recursive: true });
            symlinkSync(target, join(root, directory, name));
        }

        beforeEach(() => {
            skill('packed/core/serenity-js-screenplay');
            skill('project/node_modules/@serenity-js/core/skills/serenity-js-screenplay');
        });

        const problems = () => problemsWithLinkedSkills(join(root, 'project'), [ join(root, 'packed/core') ]);

        it("accepts a project whose agents' skill directories link the packages' skills", () => {
            link('project/.kiro/skills', 'serenity-js-screenplay', '../../node_modules/@serenity-js/core/skills/serenity-js-screenplay');
            link('project/.agents/skills', 'serenity-js-screenplay', '../../node_modules/@serenity-js/core/skills/serenity-js-screenplay');

            expect(problems()).toEqual([]);
        });

        it("reports a skill that is missing, or that the packages don't ship", () => {
            link('project/.kiro/skills', 'serenity-js-writing-tasks', '../../node_modules/@serenity-js/core/skills/serenity-js-screenplay');

            expect(problems()).toEqual([
                '.kiro/skills: links serenity-js-writing-tasks, but the packages ship serenity-js-screenplay',
                '.agents/skills: links nothing, but the packages ship serenity-js-screenplay',
            ]);
        });

        it("reports a linked skill whose files differ from the package's", () => {
            skill('project/node_modules/@serenity-js/core/skills/serenity-js-screenplay', '# Another skill\n');
            link('project/.kiro/skills', 'serenity-js-screenplay', '../../node_modules/@serenity-js/core/skills/serenity-js-screenplay');
            link('project/.agents/skills', 'serenity-js-screenplay', '../../node_modules/@serenity-js/core/skills/serenity-js-screenplay');

            expect(problems()).toEqual([
                ".kiro/skills/serenity-js-screenplay: SKILL.md differs from the package's",
                ".agents/skills/serenity-js-screenplay: SKILL.md differs from the package's",
            ]);
        });

        it('accepts no skills at all for a project without skills', () => {
            expect(problemsWithLinkedSkills(join(root, 'project'), [])).toEqual([]);
        });

        it('reports a skill linked in a project whose packages were installed without their skills', () => {
            link('project/.kiro/skills', 'serenity-js-screenplay', '../../node_modules/@serenity-js/core/skills/serenity-js-screenplay');

            expect(problemsWithLinkedSkills(join(root, 'project'), [])).toEqual([
                '.kiro/skills: links serenity-js-screenplay, but the packages were installed without their skills',
            ]);
        });
    });
});

describe('addedLinesOf', () => {
    it('reads the lines each file gained from a diff without context', () => {
        const diff = [
            'diff --git a/spec/a.spec.ts b/spec/a.spec.ts',
            '--- a/spec/a.spec.ts',
            '+++ b/spec/a.spec.ts',
            '@@ -3,0 +4,2 @@ describe',
            '+one',
            '+two',
            '@@ -10 +12 @@',
            '-old',
            '+new',
            'diff --git a/spec/b.spec.ts b/spec/b.spec.ts',
            'new file mode 100644',
            '--- /dev/null',
            '+++ b/spec/b.spec.ts',
            '@@ -0,0 +1,3 @@',
            '+a',
            '+b',
            '+c',
            'diff --git a/spec/c.spec.ts b/spec/c.spec.ts',
            'deleted file mode 100644',
            '--- a/spec/c.spec.ts',
            '+++ /dev/null',
            '@@ -1,2 +0,0 @@',
            '-gone',
            '-gone',
        ].join('\n');

        expect(addedLinesOf(diff)).toEqual(new Map([
            [ 'spec/a.spec.ts', new Set([ 4, 5, 12 ]) ],
            [ 'spec/b.spec.ts', new Set([ 1, 2, 3 ]) ],
        ]));
    });

    it('reads them from a diff with context, as a run saves it in diff.patch', () => {
        const diff = [
            'diff --git a/spec/a.spec.ts b/spec/a.spec.ts',
            '--- a/spec/a.spec.ts',
            '+++ b/spec/a.spec.ts',
            '@@ -3,4 +3,5 @@ describe',
            ' context',
            '-old',
            '+new',
            '+another',
            ' context',
            ' context',
            '\\ No newline at end of file',
        ].join('\n');

        expect(addedLinesOf(diff)).toEqual(new Map([ [ 'spec/a.spec.ts', new Set([ 4, 5 ]) ] ]));
    });

    it("takes an added line that reads as a file's header, as one whose text is '++ b/<path>' does, for the line it is, by the hunk's count of its lines", () => {
        const diff = [
            'diff --git a/src/a.ts b/src/a.ts',
            '--- a/src/a.ts',
            '+++ b/src/a.ts',
            '@@ -1,2 +1,5 @@',
            ' context',
            '+++ b/src/other.ts',
            '+@@ -0,0 +1,9 @@',
            '+--- a/src',
            ' context',
            'diff --git a/src/b.ts b/src/b.ts',
            '--- a/src/b.ts',
            '+++ b/src/b.ts',
            '@@ -0,0 +1 @@',
            '++++ b/src/c.ts',
        ].join('\n');

        expect(addedLinesOf(diff)).toEqual(new Map([ [ 'src/a.ts', new Set([ 2, 3, 4 ]) ], [ 'src/b.ts', new Set([ 1 ]) ] ]));
    });

    it("reads the paths git quotes, such as one with a non-ASCII character or a quote, and those with a space, as they're named", () => {
        const diff = [
            '+++ "b/src/caf\\303\\251.ts"',
            '@@ -0,0 +1 @@',
            '+one',
            '+++ "b/src/a \\"quoted\\" name.ts"\t',
            '@@ -0,0 +1 @@',
            '+two',
            '+++ b/src/a 🙂 name.ts\t',
            '@@ -0,0 +1 @@',
            '+three',
        ].join('\n');

        expect(addedLinesOf(diff)).toEqual(new Map([ [ 'src/café.ts', new Set([ 1 ]) ], [ 'src/a "quoted" name.ts', new Set([ 1 ]) ], [ 'src/a 🙂 name.ts', new Set([ 1 ]) ] ]));
    });
});

describe('installDependencies', () => {

    let root: string;
    let project: string;
    let saved: string;
    let commands: string[];

    beforeEach(() => {
        root = mkdtempSync(join(tmpdir(), 'skill-evaluator-install-'));
        project = join(root, 'project');
        saved = join(root, 'results', 'with-skills', 'package-lock.json');
        mkdirSync(project);
        writeFileSync(join(project, 'package-lock.json'), "{ \"the template's\": true }");
        commands = [];
    });
    afterEach(() => rmSync(root, { recursive: true, force: true }));

    // npm, standing in: install writes a lockfile, ci needs one
    const npm = (command: string, args: string[], cwd: string) => {
        commands.push(`${ command } ${ args[0] }`);
        if (args[0] === 'install') {
            writeFileSync(join(cwd, 'package-lock.json'), '{ "resolved": "the first time" }');
        }
        if (args[0] === 'ci' && ! existsSync(join(cwd, 'package-lock.json'))) {
            throw new Error('npm ci needs a lockfile');
        }
        return '';
    };

    it("resolves the dependencies the first time a project is prepared for an --out, and saves npm's lockfile in the results", () => {
        installDependencies(project, saved, npm);

        expect(commands).toEqual([ 'npm install' ]);
        expect(readFileSync(saved, 'utf8')).toBe('{ "resolved": "the first time" }');
    });

    it('installs from the saved lockfile with npm ci after that, so a resume gets the same third-party versions', () => {
        installDependencies(project, saved, npm);
        rmSync(project, { recursive: true });
        mkdirSync(project);
        commands = [];

        installDependencies(project, saved, npm);

        expect(commands).toEqual([ 'npm ci' ]);
        expect(readFileSync(join(project, 'package-lock.json'), 'utf8')).toBe('{ "resolved": "the first time" }');
    });
});

describe('PACKAGES_WITH_SKILLS', () => {
    it('names every package of the monorepo that has a skills/ directory, since the project without skills deletes only the skills of the packages that ship them', () => {
        const packages = join(workspaceRoot, 'packages');
        const shipping = readdirSync(packages, { withFileTypes: true })
            .filter(entry => entry.isDirectory() && existsSync(join(packages, entry.name, 'skills')))
            .map(entry => entry.name)
            .sort();

        expect(shipping, 'a package with skills/ in this clone').not.toEqual([]);
        expect(shipping.filter(name => ! (PACKAGES_WITH_SKILLS as readonly string[]).includes(name))).toEqual([]);
    });
});

describe('shippedSkillDirectories', () => {

    let clone: string;

    beforeEach(() => {
        clone = mkdtempSync(join(tmpdir(), 'skill-evaluator-shipped-'));
    });
    afterEach(() => rmSync(clone, { recursive: true, force: true }));

    it('are the skills/ directories of the packages that ship skills, in the clone, those it has', () => {
        mkdirSync(join(clone, 'packages', 'core', 'skills', 'serenity-js-screenplay'), { recursive: true });
        mkdirSync(join(clone, 'packages', 'rest', 'skills'), { recursive: true });

        expect(shippedSkillDirectories(clone)).toEqual([ join(clone, 'packages', 'core', 'skills') ]);
    });

    it('are none for a clone without any', () => {
        expect(shippedSkillDirectories(clone)).toEqual([]);
    });
});

describe('packagesNeededBy', () => {

    let workspace: string;
    let harness: string;

    /** A package of the workspace, in packages/, with `manifest`'s fields */
    const workspacePackage = (name: string, manifest: Record<string, unknown> = {}) => {
        const directory = join(workspace, 'packages', name);
        mkdirSync(directory, { recursive: true });
        writeFileSync(join(directory, 'package.json'), JSON.stringify({ name: `@serenity-js/${ name }`, version: '3.0.0', ...manifest }));
        return realpathSync(directory);
    };

    /** The harness, depending on `names` as workspace:*, linked into its node_modules as pnpm links them */
    const harnessDependingOn = (...names: string[]) => {
        writeFileSync(join(harness, 'package.json'), JSON.stringify({ name: '@integration/skill-evaluator', devDependencies: Object.fromEntries(names.map(name => [ `@serenity-js/${ name }`, 'workspace:*' ])) }));
        mkdirSync(join(harness, 'node_modules', '@serenity-js'), { recursive: true });
        for (const name of names.filter(name => existsSync(join(workspace, 'packages', name)))) {
            symlinkSync(join(workspace, 'packages', name), join(harness, 'node_modules', '@serenity-js', name));
        }
    };

    beforeEach(() => {
        workspace = mkdtempSync(join(tmpdir(), 'skill-evaluator-workspace-'));
        harness = join(workspace, 'integration', 'skill-evaluator');
        mkdirSync(harness, { recursive: true });
    });
    afterEach(() => rmSync(workspace, { recursive: true, force: true }));

    it("are the Serenity/JS packages the template depends on, as the harness's own dependencies resolve them", () => {
        const core = workspacePackage('core');
        const mocha = workspacePackage('mocha', { peerDependencies: { '@serenity-js/core': '^3.0.0' } });
        workspacePackage('rest', { peerDependencies: { '@serenity-js/core': '^3.0.0' } });
        harnessDependingOn('core', 'mocha', 'rest');

        expect(packagesNeededBy({ dependencies: { '@serenity-js/mocha': '^3.49.0', 'mocha': '^12.0.3' }, devDependencies: { '@serenity-js/core': '^3.49.0', 'typescript': '^5.9.3' } }, harness))
            .toEqual({ '@serenity-js/core': core, '@serenity-js/mocha': mocha });
    });

    it("and those they need in turn, by their dependencies and the peer dependencies they don't mark optional", () => {
        const core = workspacePackage('core');
        const rest = workspacePackage('rest', { peerDependencies: { '@serenity-js/core': '^3.0.0' } });
        const reporter = workspacePackage('html-reporter', {
            dependencies: { '@serenity-js/rest': '3.0.0' },
            peerDependencies: { '@serenity-js/core': '^3.0.0', '@serenity-js/web': '^3.0.0' },
            peerDependenciesMeta: { '@serenity-js/web': { optional: true } },
        });
        harnessDependingOn('core', 'rest', 'html-reporter');

        expect(packagesNeededBy({ dependencies: { '@serenity-js/html-reporter': '^3.49.0' } }, harness))
            .toEqual({ '@serenity-js/core': core, '@serenity-js/html-reporter': reporter, '@serenity-js/rest': rest });
    });

    it("refuses a package the harness doesn't depend on, naming it and what needs it", () => {
        workspacePackage('core');
        workspacePackage('web', { peerDependencies: { '@serenity-js/core': '^3.0.0' } });
        workspacePackage('html-reporter', { peerDependencies: { '@serenity-js/web': '^3.0.0' } });
        harnessDependingOn('html-reporter');

        expect(() => packagesNeededBy({ dependencies: { '@serenity-js/web': '^3.49.0' } }, harness))
            .toThrow(`the template needs @serenity-js/web, which ${ join(harness, 'package.json') } doesn't depend on: add it to its devDependencies, as "workspace:*"`);
        expect(() => packagesNeededBy({ dependencies: { '@serenity-js/html-reporter': '^3.49.0' } }, harness))
            .toThrow(`@serenity-js/html-reporter needs @serenity-js/web, which ${ join(harness, 'package.json') } doesn't depend on: add it to its devDependencies, as "workspace:*"`);
    });

    it("refuses one that resolves outside the monorepo's packages/, such as one installed from the registry", () => {
        workspacePackage('rest');
        mkdirSync(join(workspace, 'node_modules', '.pnpm', 'core'), { recursive: true });
        writeFileSync(join(workspace, 'node_modules', '.pnpm', 'core', 'package.json'), JSON.stringify({ name: '\@serenity-js/core', version: '3.49.1' }));
        harnessDependingOn('core');
        symlinkSync(join(workspace, 'node_modules', '.pnpm', 'core'), join(harness, 'node_modules', '\@serenity-js', 'core'));

        expect(() => packagesNeededBy({ dependencies: { '\@serenity-js/core': '^3.49.0' } }, harness)).toThrow(
            `\@serenity-js/core resolves to ${ realpathSync(join(workspace, 'node_modules', '.pnpm', 'core')) }, which isn't one of the monorepo's packages, in ${ realpathSync(join(workspace, 'packages')) }: depend on it as "workspace:*"`,
        );
    });

    it("refuses one the harness depends on that isn't installed in its node_modules", () => {
        harnessDependingOn('core');

        expect(() => packagesNeededBy({ dependencies: { '@serenity-js/core': '^3.49.0' } }, harness))
            .toThrow(`@serenity-js/core isn't installed in ${ join(harness, 'node_modules') }: run pnpm install in the monorepo's root`);
    });
});

// each spec starts pnpm, which a loaded runner takes seconds to do
describe('packPackages', { timeout: 30_000 }, () => {

    let workspace: string;
    let harness: string;
    let template: { directory: string, commit: string };

    beforeEach(() => {
        workspace = mkdtempSync(join(tmpdir(), 'skill-evaluator-pack-'));
        harness = join(workspace, 'integration', 'skill-evaluator');
        const core = join(workspace, 'packages', 'core');
        mkdirSync(join(core, 'lib'), { recursive: true });
        mkdirSync(join(core, 'skills', 'serenity-js-screenplay'), { recursive: true });
        writeFileSync(join(core, 'lib', 'index.js'), 'module.exports = {}\n');
        writeFileSync(join(core, 'skills', 'serenity-js-screenplay', 'SKILL.md'), '# Screenplay\n');
        // a script npm would run as it packs, which the harness doesn't: it packs the packages as they're compiled
        writeFileSync(join(core, 'package.json'), JSON.stringify({ name: '@serenity-js/core', version: '3.49.0', scripts: { prepack: `node -e "require('fs').writeFileSync('prepacked', '')"` } }));
        mkdirSync(join(harness, 'node_modules', '@serenity-js'), { recursive: true });
        writeFileSync(join(harness, 'package.json'), JSON.stringify({ name: '@integration/skill-evaluator', devDependencies: { '@serenity-js/core': 'workspace:*' } }));
        symlinkSync(core, join(harness, 'node_modules', '@serenity-js', 'core'));

        const directory = join(workspace, 'template');
        mkdirSync(directory);
        writeFileSync(join(directory, 'package.json'), JSON.stringify({ name: 'template', dependencies: { '@serenity-js/core': '^3.49.0' } }));
        const git = (...args: string[]) => execFileSync('git', [ '-c', 'user.name=spec', '-c', 'user.email=spec@localhost', '-c', 'commit.gpgsign=false', ...args ], {
            cwd: directory, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: workspace, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
        }).trim();
        git('init', '--quiet');
        git('add', '.');
        git('commit', '--quiet', '-m', 'template');
        template = { directory, commit: git('rev-parse', 'HEAD') };
    });
    afterEach(() => rmSync(workspace, { recursive: true, force: true }));

    const filesIn = (tarball: string) => execFileSync('tar', [ '-tzf', tarball ], { encoding: 'utf8' }).split('\n').filter(Boolean).sort();

    it('packs each package the template needs as it is compiled, with its skills, without running its scripts', () => {
        const { tarballs } = packPackages(template, join(workspace, 'work'), harness);

        expect(Object.keys(tarballs)).toEqual([ '@serenity-js/core' ]);
        expect(filesIn(tarballs['@serenity-js/core'])).toEqual([ 'package/lib/index.js', 'package/package.json', 'package/skills/serenity-js-screenplay/SKILL.md' ]);
        expect(existsSync(join(workspace, 'packages', 'core', 'prepacked'))).toBe(false);
    });

    /** Packs with a pnpm first on PATH that records the environment it's given, then runs the real one, and returns what it recorded */
    function environmentOfPnpm(given: Record<string, string>): Record<string, string> {
        const bin = join(workspace, 'bin');
        const recorded = join(workspace, 'pnpm.env');
        mkdirSync(bin);
        writeFileSync(join(bin, 'pnpm'), `#!/bin/sh\nenv > '${ recorded }'\nexec '${ execFileSync('which', [ 'pnpm' ], { encoding: 'utf8' }).trim() }' "$@"\n`, { mode: 0o755 });
        const host = { ...process.env };
        Object.assign(process.env, given, { PATH: `${ bin }:${ process.env.PATH }` });
        try {
            packPackages(template, join(workspace, 'work'), harness);
        }
        finally {
            for (const name of Object.keys(given)) {
                delete process.env[name];
            }
            Object.assign(process.env, host);
        }
        return Object.fromEntries(readFileSync(recorded, 'utf8').split('\n').filter(line => line.includes('=')).map(line => [ line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1) ]));
    }

    it("gives pnpm none of the harness's credentials, the agents' included, but what a command line needs to work", () => {
        const credentials = { KIRO_API_KEY: 'kiro-key', COPILOT_GITHUB_TOKEN: 'github_pat_1', GH_TOKEN: 'gho_1', NPM_TOKEN: 'npm-token', AWS_SECRET_ACCESS_KEY: 'aws-secret' };

        const names = Object.keys(environmentOfPnpm(credentials));

        expect(names).toEqual(expect.arrayContaining([ 'PATH', 'HOME' ]));
        for (const name of Object.keys(credentials)) {
            expect(names, name).not.toContain(name);
        }
    });

    it('gives pnpm the directory the host keeps its corepack downloads in, which it needs to start pnpm', () => {
        const recorded = environmentOfPnpm({ COREPACK_HOME: process.env.COREPACK_HOME ?? join(workspace, 'corepack') });

        expect(recorded.COREPACK_HOME).toBe(process.env.COREPACK_HOME ?? join(workspace, 'corepack'));
        expect(recorded.COREPACK_HOME).toBeTruthy();
    });

    it('gives pnpm the proxies and certificate authorities the host names', () => {
        const network = {
            HTTP_PROXY: 'http://proxy.example:3128', HTTPS_PROXY: 'http://proxy.example:3128', http_proxy: 'http://proxy.example:3128', https_proxy: 'http://proxy.example:3128',
            NO_PROXY: 'registry.example', no_proxy: 'registry.example', NODE_EXTRA_CA_CERTS: join(workspace, 'ca.pem'), SSL_CERT_FILE: join(workspace, 'ca.pem'), SSL_CERT_DIR: workspace,
            NODE_USE_ENV_PROXY: '1',
        };

        const recorded = environmentOfPnpm(network);

        expect(Object.fromEntries(Object.entries(recorded).filter(([ name ]) => name in network))).toEqual(network);
    });

    it("packs them byte for byte the same every time, with no time in the gzip header, so a saved lockfile's integrity hashes still match on a resume", () => {
        const sha = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');
        const first = packPackages(template, join(workspace, 'first'), harness).tarballs['@serenity-js/core'];
        const second = packPackages(template, join(workspace, 'second'), harness).tarballs['@serenity-js/core'];

        expect(sha(second)).toBe(sha(first));
        expect([ ...readFileSync(first).subarray(4, 8) ]).toEqual([ 0, 0, 0, 0 ]);
    });

    it("refuses a package that isn't compiled, saying how to compile it", () => {
        rmSync(join(workspace, 'packages', 'core', 'lib'), { recursive: true });

        expect(() => packPackages(template, join(workspace, 'work'), harness)).toThrow(/has no lib\/: compile the packages first, with make COMPILE_SCOPE=libs compile/);
    });

    it("refuses a template whose package.json at its commit isn't JSON, naming it", () => {
        writeFileSync(join(template.directory, 'package.json'), '{ not json');
        execFileSync('git', [ '-c', 'user.name=spec', '-c', 'user.email=spec@localhost', '-c', 'commit.gpgsign=false', 'commit', '--quiet', '-am', 'broken' ], {
            cwd: template.directory, env: { PATH: process.env.PATH, HOME: workspace, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
        });
        const commit = execFileSync('git', [ 'rev-parse', 'HEAD' ], { cwd: template.directory, encoding: 'utf8', env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } }).trim();

        expect(() => packPackages({ directory: template.directory, commit }, join(workspace, 'work'), harness))
            .toThrow(new RegExp(`^the package.json of ${ template.directory }, at ${ commit }, isn't JSON: `));
    });
});

// packs @serenity-js/core as it's compiled in this monorepo, as CI's integration jobs have it, after the compile job; pnpm
// packs each of the packages the template needs, and is started for each
describe('the packages the harness packs, from its own dependencies', { timeout: 60_000 }, () => {

    let root: string;

    beforeEach(() => {
        root = mkdtempSync(join(tmpdir(), 'skill-evaluator-packed-'));
    });
    afterEach(() => rmSync(root, { recursive: true, force: true }));

    // the packages that ship skills, in this clone: the skills/ of each must be in its tarball, file for file, none left out
    const withSkills = PACKAGES_WITH_SKILLS.filter(name => existsSync(join(workspaceRoot, 'packages', name, 'skills')));

    it("ship the skill files the specs' cases need of @serenity-js/core, as packages/core/skills has them, so the harness finds each in a project", () => {
        const template = join(root, 'template');
        mkdirSync(template);
        writeFileSync(join(template, 'package.json'), JSON.stringify({ name: 'template', dependencies: { '@serenity-js/core': '^3.49.0', '@serenity-js/mocha': '^3.49.0' } }));
        const git = (...args: string[]) => execFileSync('git', [ '-c', 'user.name=spec', '-c', 'user.email=spec@localhost', '-c', 'commit.gpgsign=false', ...args ], {
            cwd: template, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: root, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
        }).trim();
        git('init', '--quiet');
        git('add', '.');
        git('commit', '--quiet', '-m', 'template');

        const { tarballs } = packPackages({ directory: template, commit: git('rev-parse', 'HEAD') }, join(root, 'work'));

        expect(Object.keys(tarballs)).toEqual([ '@serenity-js/core', '@serenity-js/mocha' ]);
        expect(withSkills, 'a package that ships skills, in this clone').toContain('core');
        for (const name of withSkills) {
            const packed = execFileSync('tar', [ '-tzf', tarballs[`@serenity-js/${ name }`] ], { encoding: 'utf8' }).split('\n').filter(Boolean);
            const sources = join(workspaceRoot, 'packages', name, 'skills');
            expect(packed, name).toContain('package/lib/index.js');
            expect(packed.filter(file => file.startsWith('package/skills/')).sort(), `the skills of @serenity-js/${ name } in its tarball`)
                .toEqual(readdirSync(sources, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile()).map(entry => `package/skills/${ relative(sources, join(entry.parentPath, entry.name)).split(sep).join('/') }`).sort());
        }
        const installed = join(root, 'project', 'node_modules', '@serenity-js', 'core');
        mkdirSync(installed, { recursive: true });
        execFileSync('tar', [ '-xzf', tarballs['@serenity-js/core'], '--strip-components=1', '-C', installed ]);

        const needed = [ ...Specs.read(join(evalRoot, 'specs'), gitDirectoryDiff(run)).cases.values() ]
            .flatMap(found => found.definition.skills)
            .filter(file => file.startsWith('@serenity-js/core/'));
        const inTheSources = (file: string) => existsSync(join(workspaceRoot, 'packages', 'core', 'skills', file.slice('@serenity-js/core/'.length)));

        expect(needed.length).toBeGreaterThan(0);
        expect(new InstalledSkills(join(root, 'project'), nodeFilesystem()).missingOf(needed)).toEqual([ ...new Set(needed) ].filter(file => ! inTheSources(file)));
    });

    it("packs the packages with their dependencies on each other as versions, not workspace:*, as a release does, so the template's own dependencies on the tarballs satisfy them", () => {
        const template = join(root, 'template');
        mkdirSync(template);
        writeFileSync(join(template, 'package.json'), JSON.stringify({ name: 'template', dependencies: { '@serenity-js/rest': '^3.49.0' } }));
        const git = (...args: string[]) => execFileSync('git', [ '-c', 'user.name=spec', '-c', 'user.email=spec@localhost', '-c', 'commit.gpgsign=false', ...args ], {
            cwd: template, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: root, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
        }).trim();
        git('init', '--quiet');
        git('add', '.');
        git('commit', '--quiet', '-m', 'template');

        const { tarballs } = packPackages({ directory: template, commit: git('rev-parse', 'HEAD') }, join(root, 'work'));

        expect(Object.keys(tarballs)).toContain('@serenity-js/core');
        for (const [ name, tarball ] of Object.entries(tarballs)) {
            const manifest = execFileSync('tar', [ '-xzOf', tarball, 'package/package.json' ], { encoding: 'utf8' });
            expect(manifest, name).not.toContain('workspace:');
        }
        const rest = JSON.parse(execFileSync('tar', [ '-xzOf', tarballs['@serenity-js/rest'], 'package/package.json' ], { encoding: 'utf8' })) as { version: string, dependencies: Record<string, string> };
        const core = JSON.parse(execFileSync('tar', [ '-xzOf', tarballs['@serenity-js/core'], 'package/package.json' ], { encoding: 'utf8' })) as { version: string };
        expect(rest.dependencies['@serenity-js/core']).toBe(core.version);
    });
});

// installs @serenity-js/core, as packed from this monorepo, into a minimal template twice, as run does for its two conditions,
// which takes npm and the registry, as CI's integration jobs have them
describe('the projects with and without skills', { timeout: 240_000 }, () => {

    let root: string;

    beforeEach(() => {
        root = mkdtempSync(join(tmpdir(), 'skill-evaluator-projects-'));
    });
    afterEach(() => rmSync(root, { recursive: true, force: true }));

    /** Every file, symlink and directory under `directory`, by its path, with what's in it: a file's hash, a link's target */
    function contentsOf(directory: string): Map<string, string> {
        const contents = new Map<string, string>();
        const visit = (current: string) => {
            for (const entry of readdirSync(current, { withFileTypes: true })) {
                const path = join(current, entry.name);
                const key = relative(directory, path).split(sep).join('/');
                if (entry.isSymbolicLink()) {
                    contents.set(key, `-> ${ readlinkSync(path) }`);
                }
                else if (entry.isDirectory()) {
                    contents.set(key, 'directory');
                    visit(path);
                }
                else {
                    contents.set(key, createHash('sha256').update(readFileSync(path)).digest('hex'));
                }
            }
        };
        visit(directory);
        return contents;
    }

    it('have the same node_modules, installed from the same tarballs and lockfile, but for the skills/ directories of the @serenity-js packages', () => {
        const template = join(root, 'template');
        mkdirSync(template);
        writeFileSync(join(template, 'package.json'), JSON.stringify({ name: 'template', version: '1.0.0', dependencies: { '@serenity-js/core': '^3.49.0', '@serenity-js/assertions': '^3.49.0', '@serenity-js/rest': '^3.49.0' } }));
        const git = (...args: string[]) => execFileSync('git', [ '-c', 'user.name=spec', '-c', 'user.email=spec@localhost', '-c', 'commit.gpgsign=false', ...args ], {
            cwd: template, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: root, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
        }).trim();
        git('init', '--quiet');
        git('add', '.');
        git('commit', '--quiet', '-m', 'template');
        const pinned = { directory: template, commit: git('rev-parse', 'HEAD') };
        const work = join(root, 'work');
        const lockfile = join(root, 'lockfile', 'package-lock.json');
        const { tarballs } = packPackages(pinned, work);
        // rest needs core and assertions, which the template lists too: each is installed once, from its tarball, with no overrides
        expect(Object.keys(tarballs)).toEqual([ '@serenity-js/assertions', '@serenity-js/core', '@serenity-js/rest' ]);

        const withSkills = prepareProject(pinned, tarballs, work, lockfile, { name: 'with-skills', skillDirectories: shippedSkillDirectories(workspaceRoot) });
        const withoutSkills = prepareProject(pinned, tarballs, work, lockfile, { name: 'without-skills', skillDirectories: [] });

        const [ skilled, unskilled ] = [ contentsOf(join(withSkills, 'node_modules')), contentsOf(join(withoutSkills, 'node_modules')) ];
        const differing = [ ...new Set([ ...skilled.keys(), ...unskilled.keys() ]) ].filter(path => skilled.get(path) !== unskilled.get(path)).sort();

        expect(skilled.has('@serenity-js/core/skills')).toBe(true);
        expect(unskilled.has('@serenity-js/core/skills')).toBe(false);
        expect(differing.length).toBeGreaterThan(0);
        expect(differing.filter(path => ! /^@serenity-js\/[^/]+\/skills(\/|$)/.test(path))).toEqual([]);
        // and so, with the same lockfile, in the third-party packages, which are the same versions
        expect(readFileSync(join(withSkills, 'package-lock.json'), 'utf8')).toBe(readFileSync(join(withoutSkills, 'package-lock.json'), 'utf8'));
        expect(readFileSync(join(withSkills, 'package.json'), 'utf8')).toBe(readFileSync(join(withoutSkills, 'package.json'), 'utf8'));
        // the agents' skill directories link the skills in one, and nothing in the other
        expect(problemsWithLinkedSkills(withSkills, shippedSkillDirectories(workspaceRoot))).toEqual([]);
        expect(problemsWithLinkedSkills(withoutSkills, [])).toEqual([]);
    });
});

import { cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { run } from '../src/child-processes.ts';
import { validateSpecs } from '../src/commands/validate.ts';
import { InstalledSkills } from '../src/installed-skills.ts';
import { gitDirectoryDiff } from '../src/rules.ts';
import { Specs } from '../src/specs.ts';
import { hashOf } from '../src/tree.ts';
import { Verdict } from '../src/verdict.ts';
import { MemoryFilesystem } from './memory-filesystem.ts';

const FIXTURE = join(import.meta.dirname, 'fixtures', 'specs');
const read = (directory: string) => Specs.read(directory, gitDirectoryDiff(run));

describe('a specs directory', () => {

    describe("its cases' requests", () => {

        let copy: string;

        beforeEach(() => {
            copy = join(mkdtempSync(join(tmpdir(), 'skill-evaluator-requests-')), 'specs');
            cpSync(FIXTURE, copy, { recursive: true });
        });
        afterEach(() => rmSync(dirname(copy), { recursive: true, force: true }));

        const hashes = () => read(copy).requestHashes(hashOf);

        it("hash each case's prompt, definition, reference solution and starting project, and nothing else of the specs", () => {
            const before = hashes();
            writeFileSync(join(copy, 'rules', 'strict-equality', 'README.md'), 'changed\n');

            expect(Object.keys(before)).toEqual([ 'greet-a-visitor' ]);
            expect(before['greet-a-visitor']).toMatch(/^sha256:[\da-f]{64}$/);
            expect(hashes()).toEqual(before);
        });

        it.each([
            [ 'its prompt', 'cases/greet-a-visitor/prompt.md' ],
            [ 'its reference solution', 'cases/greet-a-visitor/expected/src/greeting.ts' ],
            [ 'its project', 'projects/greeter/project.json' ],
            [ 'its definition, such as the skill files it needs', 'cases/greet-a-visitor/case.json' ],
        ])('change when %s changes', (_, file) => {
            const before = hashes();
            writeFileSync(join(copy, file), `${ readFileSync(join(copy, file), 'utf8') } `);

            expect(hashes()['greet-a-visitor']).not.toBe(before['greet-a-visitor']);
        });
    });

    describe('as the made-up one has it', () => {

        const specs = read(FIXTURE);

        it('has its cases, with their prompts and definitions', () => {
            const greeting = specs.cases.get('greet-a-visitor')!;

            expect([ ...specs.cases.keys() ]).toEqual([ 'greet-a-visitor' ]);
            expect(greeting.prompt).toBe('Greet each visitor by name, and add a test for it.\n');
            expect(greeting.definition).toEqual({
                kind: 'new feature',
                project: 'greeter',
                rules: [ 'strict-equality', 'descriptive-names' ],
                skills: [ '@example/greetings/writing-greetings/SKILL.md' ],
                apis: [ 'mathjs' ],
                noDoneChecks: 'its scenario calls no API, and what a correct greeting is has many forms',
            });
            expect(greeting.expected).toBe(join(FIXTURE, 'cases', 'greet-a-visitor', 'expected'));
        });

        it('has no done check for a case whose done checks can not be used, which validate reports', () => {
            const copy = join(mkdtempSync(join(tmpdir(), 'skill-evaluator-unusable-')), 'specs');
            try {
                cpSync(FIXTURE, copy, { recursive: true });
                const file = join(copy, 'cases', 'greet-a-visitor', 'case.json');
                const json = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
                delete json.noDoneChecks;
                json.unchanged = [ '../x' ];
                writeFileSync(file, JSON.stringify(json));

                expect(read(copy).cases.get('greet-a-visitor')!.doneChecks).toEqual([]);
            }
            finally {
                rmSync(dirname(copy), { recursive: true, force: true });
            }
        });

        it("names the skill files its case needs as the agents' streams name what they read: by the skill's directory and the file's path in it", () => {
            const found = read(FIXTURE).cases.get('greet-a-visitor')!;
            found.definition.skills = [ '@example/greetings/writing-greetings/SKILL.md', 'greetings/writing-farewells/references/tone.md' ];

            expect(found.skillFiles()).toEqual([ 'writing-greetings/SKILL.md', 'writing-farewells/references/tone.md' ]);
        });

        it("names, of the skill files its case needs, those that aren't among the unshipped, by their package, as the streams name them", () => {
            const found = read(FIXTURE).cases.get('greet-a-visitor')!;
            // two packages with a skill of the same name, of which only one ships it
            found.definition.skills = [ '@a/greetings/writing-greetings/SKILL.md', '@b/greetings/writing-greetings/SKILL.md', '@b/greetings/writing-greetings/tone.md' ];

            expect(found.skillFilesExcept([ '@a/greetings/writing-greetings/SKILL.md', '@b/greetings/writing-greetings/tone.md' ])).toEqual([ 'writing-greetings/SKILL.md' ]);
        });

        it('has its projects, with the fixture copied over the template', () => {
            const greeter = specs.projects.get('greeter')!;

            expect(greeter.definition.template).toEqual({ repository: 'https://github.com/example/greeter-template', commit: '0123456789abcdef0123456789abcdef01234567' });
            expect(greeter.definition.directories).toEqual({ VISITORS_DIR: 'visitors' });
            expect(greeter.fixture).toBe(join(FIXTURE, 'projects', 'greeter', 'fixture'));
        });

        it('has its rules: those patterns score, and those without patterns', () => {
            const rules = specs.rules;

            expect([ ...rules.keys() ]).toEqual([ 'const-over-let', 'descriptive-names', 'strict-equality' ]);
            expect(rules.get('strict-equality')!.frontmatter).toEqual({
                title: 'values are compared with === and !==, not == and !=',
                source: '@example/greetings/writing-greetings/SKILL.md#comparing-values',
                followsTheProject: 'file',
            });
            expect(rules.get('strict-equality')!.patterns).toBeDefined();
            expect(rules.get('descriptive-names')!.patterns).toBeUndefined();
            expect(rules.get('descriptive-names')!.text).toMatch(/^A name of one or two letters/);
        });

        it("has each rule's examples, with the verdict each must get", () => {
            const examples = (rule: string) => specs.rules.get(rule)!.examples.map(example => `${ example.path }: ${ example.expected }`);

            expect(examples('strict-equality')).toEqual([
                'rules/strict-equality/pass/compares-strictly.ts: pass',
                'rules/strict-equality/fail/compares-loosely.ts: fail',
                'rules/strict-equality/fail/in-another-file: fail',
                'rules/strict-equality/n-a/compares-nothing.ts: n/a',
                'rules/strict-equality/n-a/follows-the-file: n/a',
            ]);
            expect(specs.rules.get('descriptive-names')!.examples.map(example => example.expected)).toEqual([ Verdict.pass, Verdict.fail, Verdict.notApplicable ]);
        });

        it('is valid, with every pattern rule getting the verdict each of its examples says', () => {
            expect(specs.validate()).toEqual([]);
        });
    });

    describe("a case's unchanged paths", () => {

        it("are valid when the project has them, as its fixture has them, or as a replacement's file is there", () => {
            const root = mkdtempSync(join(tmpdir(), 'skill-evaluator-unchanged-'));
            try {
                cpSync(FIXTURE, root, { recursive: true });
                const file = join(root, 'cases', 'greet-a-visitor', 'case.json');
                const json = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
                delete json.noDoneChecks;
                json.unchanged = [ 'src', 'src/visitors.ts', 'package.json' ];
                writeFileSync(file, JSON.stringify(json));

                expect(read(root).validate()).toEqual([]);
            }
            finally {
                rmSync(root, { recursive: true, force: true });
            }
        });
    });

    describe('when something is wrong', () => {

        let root: string;
        const path = (file: string) => join(root, file);
        const write = (file: string, content: string) => {
            mkdirSync(dirname(path(file)), { recursive: true });
            writeFileSync(path(file), content);
        };
        const edit = (file: string, change: (content: string) => string) => writeFileSync(path(file), change(readFileSync(path(file), 'utf8')));
        const editJson = (file: string, change: (json: Record<string, unknown>) => void) => edit(file, content => {
            const json = JSON.parse(content);
            change(json);
            return JSON.stringify(json);
        });
        const CASE = 'cases/greet-a-visitor';
        const CASE_JSON = `${ CASE }/case.json`;

        beforeEach(() => {
            root = mkdtempSync(join(tmpdir(), 'skill-evaluator-specs-'));
            cpSync(FIXTURE, root, { recursive: true });
        });

        afterEach(() => {
            rmSync(root, { recursive: true, force: true });
        });

        it.each<[ string, () => void, string[] ]>([
            [ 'a top-level directory is missing', () => rmSync(path('projects'), { recursive: true }), [
                'projects/ is missing: a specs directory has cases/, rules/ and projects/',
                `${ CASE_JSON }: project is "greeter", which isn't in projects/`,
            ] ],
            [ 'a top-level directory is a file', () => {
                rmSync(path('projects'), { recursive: true });
                write('projects', '');
            }, [
                'projects/ is missing: a specs directory has cases/, rules/ and projects/',
                `${ CASE_JSON }: project is "greeter", which isn't in projects/`,
            ] ],
            [ 'a case has no prompt', () => rmSync(path(`${ CASE }/prompt.md`)), [
                `${ CASE }/prompt.md is missing`,
            ] ],
            [ 'a case has something else', () => write(`${ CASE }/notes.md`, ''), [
                `${ CASE }/notes.md isn't part of a case, which holds prompt.md, case.json and expected/`,
            ] ],
            [ "a case's expected/ is a file", () => {
                rmSync(path(`${ CASE }/expected`), { recursive: true });
                write(`${ CASE }/expected`, '');
            }, [
                `${ CASE }/expected is a file, not a directory`,
            ] ],
            [ "a case's prompt.md is a directory", () => {
                rmSync(path(`${ CASE }/prompt.md`));
                mkdirSync(path(`${ CASE }/prompt.md`));
            }, [
                `${ CASE }/prompt.md is a directory, not a file`,
            ] ],
            [ "a pattern rule's pass/ is a file", () => {
                rmSync(path('rules/strict-equality/pass'), { recursive: true });
                write('rules/strict-equality/pass', '');
            }, [
                'rules/strict-equality/pass is a file, not a directory',
                'rules/strict-equality has no pass/ example: every pattern rule has at least one pass/ and one fail/',
            ] ],
            [ 'cases/ holds a file', () => write('cases/README.md', ''), [
                "cases/README.md isn't a case: cases/ holds a directory for each",
            ] ],
            [ "case.json isn't JSON", () => write(CASE_JSON, '{ "kind": '), [
                expect.stringMatching(new RegExp(`^${ CASE_JSON } isn't JSON: `)),
            ] ],
            [ 'case.json has wrong fields', () => editJson(CASE_JSON, json => {
                json.kind = 7;
                json.apis = [ 'weather' ];
                json.skills = [ 'SKILL.md', '@serenity-js/core/skill/../x.md', '@serenity-js/core/skill/./x.md' ];
                json.rule = 'strict-equality';
            }), [
                `${ CASE_JSON }: kind is 7, not a string`,
                `${ CASE_JSON }: skills[0] is "SKILL.md", not a skill file, as <package>/<skill>/<path>`,
                `${ CASE_JSON }: skills[1] is "@serenity-js/core/skill/../x.md", not a skill file, as <package>/<skill>/<path>`,
                `${ CASE_JSON }: skills[2] is "@serenity-js/core/skill/./x.md", not a skill file, as <package>/<skill>/<path>`,
                `${ CASE_JSON }: apis[0] is "weather", not one of mathjs, frankfurter`,
                `${ CASE_JSON }: rule isn't a field it takes: kind, project, rules, skills, apis, wrongAnswers, done, unchanged, noDoneChecks`,
            ] ],
            [ 'case.json names a project and a rule there are none of', () => editJson(CASE_JSON, json => {
                json.project = 'shop';
                json.rules = [ 'strict-equality', 'no-semicolons' ];
            }), [
                `${ CASE_JSON }: project is "shop", which isn't in projects/`,
                `${ CASE_JSON }: rules[1] is "no-semicolons", which isn't in rules/`,
            ] ],
            [ 'a case says nothing of what makes a run correct besides its tests passing', () => editJson(CASE_JSON, json => {
                delete json.noDoneChecks;
            }), [
                `${ CASE_JSON } has no wrongAnswers, done patterns, unchanged paths or noDoneChecks: say what makes a run correct besides its tests passing, or why there is nothing to say`,
            ] ],
            [ 'a case says why it has no done checks, and has some', () => editJson(CASE_JSON, json => {
                json.done = [ { description: 'greets', in: [ 'src' ], expect: 'some', text: 'Hello' } ];
            }), [
                `${ CASE_JSON } has noDoneChecks, which says why it has none, and has done patterns`,
            ] ],
            [ "a case's done patterns and wrong answers have wrong fields", () => editJson(CASE_JSON, json => {
                delete json.noDoneChecks;
                json.done = [ { description: 'greets', in: [], expect: 'all', text: 'Hello' } ];
                json.wrongAnswers = [ { api: 'mathjs', result: '4' } ];
            }), [
                `${ CASE_JSON }: wrongAnswers[0].answer is missing`,
                `${ CASE_JSON }: done[0].in is [], not a list of one path or more`,
                `${ CASE_JSON }: done[0].expect is "all", not one of some, none`,
            ] ],
            [ "a case's done patterns can't be used", () => editJson(CASE_JSON, json => {
                delete json.noDoneChecks;
                json.done = [ { description: 'greets', in: [ '../x' ], expect: 'some', text: '(' }, { description: 'either', in: [ 'src' ], expect: 'some' } ];
            }), [
                `${ CASE_JSON }: done[0]: in[0] is ../x, which isn't a path inside the project`,
                expect.stringMatching(new RegExp(`^${ CASE_JSON }: done\\[0\\]: text isn't a regular expression: `)),
                `${ CASE_JSON }: done[1] has neither text nor a rule: it has one of them`,
            ] ],
            [ 'a case says only which files it leaves as they started, and why it has no done checks', () => editJson(CASE_JSON, json => {
                json.unchanged = [ 'src' ];
            }), [
                `${ CASE_JSON } has noDoneChecks, which says why it has none, and has unchanged paths`,
            ] ],
            [ "a case's unchanged paths aren't a list of paths inside the project", () => editJson(CASE_JSON, json => {
                delete json.noDoneChecks;
                json.unchanged = [ '../x', '.', 'src/../spec' ];
            }), [
                `${ CASE_JSON }: unchanged[0] is ../x, which isn't a path inside the project`,
                `${ CASE_JSON }: unchanged[1] is ., which is the project itself: name the files or directories inside it`,
                `${ CASE_JSON }: unchanged[2] is src/../spec, which should be written as spec`,
            ] ],
            [ "a case's unchanged paths are none", () => editJson(CASE_JSON, json => {
                delete json.noDoneChecks;
                json.unchanged = [];
            }), [
                `${ CASE_JSON }: unchanged is [], not a list of one path or more`,
            ] ],
            [ "a case's unchanged path has a typo, so the project doesn't have it", () => editJson(CASE_JSON, json => {
                delete json.noDoneChecks;
                json.unchanged = [ 'src/visitor.ts', 'src/visitors.ts' ];
            }), [
                `${ CASE_JSON }: unchanged[0] is src/visitor.ts, which the greeter project doesn't have, after its fixture and replacements`,
            ] ],
            [ "a case's unchanged path is under one a run's changes leave out", () => editJson(CASE_JSON, json => {
                delete json.noDoneChecks;
                json.unchanged = [ 'node_modules/left-pad', 'reports/', 'visitors/queue.json', '.kiro/steering' ];
            }), [
                `${ CASE_JSON }: unchanged[0] is node_modules/left-pad, which is under node_modules, which a run's changes leave out`,
                `${ CASE_JSON }: unchanged[1] is reports/, which a run's changes leave out`,
                `${ CASE_JSON }: unchanged[2] is visitors/queue.json, which is under visitors, which a run's changes leave out`,
                `${ CASE_JSON }: unchanged[3] is .kiro/steering, which is under .kiro, which a run's changes leave out`,
            ] ],
            [ "a case's unchanged directory has a path a run's changes leave out inside it", () => {
                editJson('projects/greeter/project.json', json => {
                    json.ignored = [ 'reports/', 'src/generated/', 'src/dist' ];
                });
                editJson(CASE_JSON, json => {
                    delete json.noDoneChecks;
                    json.unchanged = [ 'src/', '.github' ];
                });
            }, [
                `${ CASE_JSON }: unchanged[0] is src/, which contains src/generated, src/dist, which a run's changes leave out, so a change to them would go unnoticed: name the paths you mean instead`,
                `${ CASE_JSON }: unchanged[1] is .github, which contains .github/skills, which a run's changes leave out, so a change to them would go unnoticed: name the paths you mean instead`,
            ] ],
            [ "a case's wrong answer is for an API it doesn't call, or is the right one", () => editJson(CASE_JSON, json => {
                delete json.noDoneChecks;
                json.wrongAnswers = [ { api: 'frankfurter', base: 'EUR', symbol: 'USD', answer: -1 }, { api: 'mathjs', result: '4', answer: '4' } ];
            }), [
                `${ CASE_JSON }: wrongAnswers[0] is for the frankfurter API, which the case's apis don't list`,
                `${ CASE_JSON }: wrongAnswers[1]: answer is 4, the right answer, which would answer nothing wrongly`,
            ] ],
            [ 'a reference solution has two markers', () => edit(`${ CASE }/expected/src/greeting.ts`, content => content.replace("'Hello!'", "'Hello!'    // wrong: 'Hello!' => 'Hi!'")), [
                `${ CASE }/expected has 2 markers of its expected value, and may have one at most`,
            ] ],
            [ "a marker's value isn't on its line", () => edit(`${ CASE }/expected/spec/greeting.spec.ts`, content => content.replace("wrong: 'Hello, Ada!'", "wrong: 'Hello, Alan!'")), [
                `${ CASE }/expected/spec/greeting.spec.ts:7: the marker makes 'Hello, Alan!' wrong, but the code on its line doesn't have 'Hello, Alan!'`,
            ] ],
            [ "project.json's fields are wrong", () => editJson('projects/greeter/project.json', json => {
                delete (json.template as Record<string, unknown>).commit;
                json.directories = { VISITORS_DIR: 1, 'NOT A NAME': 2 };
            }), [
                'projects/greeter/project.json: template.commit is missing',
                'projects/greeter/project.json: directories.VISITORS_DIR is 1, not a string',
                'projects/greeter/project.json: directories["NOT A NAME"] is 2, not a string',
            ] ],
            [ "project.json's commit isn't a string", () => editJson('projects/greeter/project.json', json => {
                (json.template as Record<string, unknown>).commit = 123;
            }), [
                'projects/greeter/project.json: template.commit is 123, not a commit SHA, as hexadecimal',
            ] ],
            [ "project.json's directories are a list, whose entries would otherwise pass as an object's", () => editJson('projects/greeter/project.json', json => {
                json.directories = [ 'visitors' ];
            }), [
                'projects/greeter/project.json: directories is ["visitors"], not an object',
            ] ],
            [ "project.json's directories aren't an object, and it has a field whose name a dot can't show", () => editJson('projects/greeter/project.json', json => {
                json.directories = null;
                json['ignored.paths'] = [];
            }), [
                'projects/greeter/project.json: directories is null, not an object',
                `projects/greeter/project.json: ["ignored.paths"] isn't a field it takes: template, replacements, directories, ignored`,
            ] ],
            [ "project.json's paths aren't inside the project", () => editJson('projects/greeter/project.json', json => {
                json.directories = { SHARED_DIR: '../shared', ROOT_DIR: '.', ABSOLUTE_DIR: '/tmp/visitors', EMPTY_DIR: '' };
                json.replacements = [ { file: '../package.json', text: 'a', with: 'b' }, { file: 'src/../../outside.ts', text: 'a', with: 'b' } ];
                json.ignored = [ 'reports/', './', '/', '../outside' ];
            }), [
                "projects/greeter/project.json: replacements[0].file is ../package.json, which isn't a path inside the project",
                "projects/greeter/project.json: replacements[1].file is src/../../outside.ts, which isn't a path inside the project",
                "projects/greeter/project.json: directories.SHARED_DIR is ../shared, which isn't a path inside the project",
                'projects/greeter/project.json: directories.ROOT_DIR is ., which is the project itself, not a directory inside it',
                "projects/greeter/project.json: directories.ABSOLUTE_DIR is /tmp/visitors, which isn't a path inside the project",
                'projects/greeter/project.json: directories.EMPTY_DIR is "", which is the project itself, not a directory inside it',
                'projects/greeter/project.json: ignored[1] is ./, which is the project itself, not a path inside it',
                "projects/greeter/project.json: ignored[2] is /, which isn't a path inside the project",
                "projects/greeter/project.json: ignored[3] is ../outside, which isn't a path inside the project",
            ] ],
            [ "project.json's directories are variables the harness's checks or the agents rely on", () => editJson('projects/greeter/project.json', json => {
                json.directories = { HOME: 'home', PATH: 'bin', TMPDIR: 'tmp', npm_config_cache: 'cache', NPM_CONFIG_USERCONFIG: 'rc', LC_ALL: 'locale', NO_PROXY: 'proxy', KIRO_HOME: 'kiro', COPILOT_GITHUB_TOKEN: 'token', 'NOT A NAME': 'x' };
            }), [
                'projects/greeter/project.json: directories.HOME names HOME, which the harness, its checks or the agents rely on',
                'projects/greeter/project.json: directories.PATH names PATH, which the harness, its checks or the agents rely on',
                'projects/greeter/project.json: directories.TMPDIR names TMPDIR, which the harness, its checks or the agents rely on',
                'projects/greeter/project.json: directories.npm_config_cache names npm_config_cache, which the harness, its checks or the agents rely on',
                'projects/greeter/project.json: directories.NPM_CONFIG_USERCONFIG names NPM_CONFIG_USERCONFIG, which the harness, its checks or the agents rely on',
                'projects/greeter/project.json: directories.LC_ALL names LC_ALL, which the harness, its checks or the agents rely on',
                'projects/greeter/project.json: directories.NO_PROXY names NO_PROXY, which the harness, its checks or the agents rely on',
                'projects/greeter/project.json: directories.KIRO_HOME names KIRO_HOME, which the harness, its checks or the agents rely on',
                'projects/greeter/project.json: directories.COPILOT_GITHUB_TOKEN names COPILOT_GITHUB_TOKEN, which the harness, its checks or the agents rely on',
                "projects/greeter/project.json: directories.NOT A NAME isn't an environment variable's name: letters, digits and _, not starting with a digit",
            ] ],
            [ "a replacement's text is empty", () => editJson('projects/greeter/project.json', json => {
                json.replacements = [ { file: 'package.json', text: '', with: 'b' } ];
            }), [
                'projects/greeter/project.json: replacements[0].text is empty, which would match everywhere',
            ] ],
            [ "the template commit isn't a SHA", () => editJson('projects/greeter/project.json', json => {
                (json.template as Record<string, unknown>).commit = '--output=/tmp/x';
            }), [
                'projects/greeter/project.json: template.commit is "--output=/tmp/x", not a commit SHA, as hexadecimal',
            ] ],
            [ 'a rule has a hidden symbolic link in an example', () => {
                write('rules/descriptive-names/pass/dotfiles/after/greeting.ts', 'export const greeting = () => `Hello!`;\n');
                symlinkSync('/etc/hosts', path('rules/descriptive-names/pass/dotfiles/after/.env'));
            }, [
                'rules/descriptive-names/pass/dotfiles/after/.env is a symbolic link, which a specs directory may not have',
            ] ],
            [ 'a case, a project or a rule has a symbolic link in it', () => {
                symlinkSync('/etc', path('cases/greet-a-visitor/expected/secrets'));
                symlinkSync('../../../outside', path('projects/greeter/fixture/escape'));
                // an example is read too, as runs are scored
                symlinkSync('/etc/hosts', path('rules/descriptive-names/pass/leak.ts'));
                symlinkSync('/etc', path('rules/descriptive-names/fail/one-letter-names/after/secrets'));
            }, [
                'cases/greet-a-visitor/expected/secrets is a symbolic link, which a specs directory may not have',
                'projects/greeter/fixture/escape is a symbolic link, which a specs directory may not have',
                'rules/descriptive-names/fail/one-letter-names/after/secrets is a symbolic link, which a specs directory may not have',
                'rules/descriptive-names/pass/leak.ts is a symbolic link, which a specs directory may not have',
            ] ],
            [ 'a project has no project.json', () => rmSync(path('projects/greeter/project.json')), [
                'projects/greeter/project.json is missing',
            ] ],
            [ 'a rule has no README', () => rmSync(path('rules/descriptive-names/README.md')), [
                'rules/descriptive-names/README.md is missing',
            ] ],
            [ 'a rule has something else', () => write('rules/descriptive-names/check.ts', ''), [
                "rules/descriptive-names/check.ts isn't part of a rule, which holds README.md, rule.yml, applies.yml, pass/, fail/ and n-a/",
            ] ],
            [ 'a README has no frontmatter', () => write('rules/descriptive-names/README.md', 'Names say what a value is for.\n'), [
                'rules/descriptive-names/README.md has no frontmatter: it starts with a line of ---, then the title and the source, then ---',
            ] ],
            [ "a README's frontmatter is wrong", () => edit('rules/strict-equality/README.md', content => content.replace('followsTheProject: file', 'followsTheProject: repository\nowner: me')), [
                'rules/strict-equality/README.md: followsTheProject is "repository", not one of file, project',
                "rules/strict-equality/README.md: owner isn't a field it takes: title, source, followsTheProject",
            ] ],
            [ "a README's source isn't a skill's section", () => edit('rules/strict-equality/README.md', content => content.replace('SKILL.md#comparing-values', 'SKILL.md')), [
                'rules/strict-equality/README.md: source is "@example/greetings/writing-greetings/SKILL.md", not a section of a skill file, as <package>/<skill>/<path>#<section>',
            ] ],
            [ 'a rule without patterns follows the project', () => edit('rules/descriptive-names/README.md', content => content.replace('title:', 'followsTheProject: file\ntitle:')), [
                "rules/descriptive-names/README.md: followsTheProject only applies to a rule.yml's violations, and the rule has no rule.yml",
            ] ],
            [ "rule.yml isn't what the harness takes", () => edit('rules/strict-equality/rule.yml', content => content
                .replace('id: strict-equality', 'id: loose-equality')
                .replace('language: TypeScript', 'language: JavaScript\nfix: $A === $B')), [
                `rules/strict-equality/rule.yml: id is "loose-equality", not strict-equality, the rule's directory`,
                'rules/strict-equality/rule.yml: language is "JavaScript", not TypeScript',
                "rules/strict-equality/rule.yml: fix isn't allowed: a rule finds code, and changes none",
            ] ],
            [ "rule.yml isn't YAML", () => write('rules/strict-equality/rule.yml', 'id: [ strict-equality\n'), [
                expect.stringMatching(/^rules\/strict-equality\/rule\.yml isn't YAML: /),
            ] ],
            [ "ast-grep can't use a rule", () => edit('rules/strict-equality/applies.yml', content => content.replace('kind: binary_expression', 'kind: binary_expresion')), [
                expect.stringMatching(/^rules\/strict-equality\/applies\.yml: ast-grep can't use its rule: .*Kind `binary_expresion` is invalid/),
            ] ],
            [ "applies.yml's id isn't the rule's", () => edit('rules/strict-equality/applies.yml', content => content.replace('strict-equality.applies', 'strict-equality')), [
                `rules/strict-equality/applies.yml: id is "strict-equality", not strict-equality.applies, the rule's directory and .applies`,
            ] ],
            [ 'a rule has applies.yml without rule.yml', () => write('rules/descriptive-names/applies.yml', 'id: descriptive-names.applies\nlanguage: TypeScript\nrule:\n  kind: identifier\n'), [
                'rules/descriptive-names has applies.yml, but no rule.yml: a pattern rule has both, and a rule without patterns has README.md only',
            ] ],
            [ 'a pattern rule has no fail/ example', () => rmSync(path('rules/strict-equality/fail'), { recursive: true }), [
                'rules/strict-equality has no fail/ example: every pattern rule has at least one pass/ and one fail/',
            ] ],
            [ "an example isn't one", () => write('rules/descriptive-names/pass/notes.md', ''), [
                "rules/descriptive-names/pass/notes.md isn't an example: one is a .ts file, or a directory with after/",
            ] ],
            [ 'a directory example has no after/', () => rmSync(path('rules/descriptive-names/fail/one-letter-names/after'), { recursive: true }), [
                'rules/descriptive-names/fail/one-letter-names/after is missing',
            ] ],
            [ 'a directory example has something else', () => write('rules/descriptive-names/fail/one-letter-names/notes.md', ''), [
                "rules/descriptive-names/fail/one-letter-names/notes.md isn't part of an example, which holds before/, after/, request.md and reply.md",
            ] ],
            [ "a pattern rule's example gets another verdict", () => write('rules/strict-equality/pass/compares-strictly.ts', "export const isAnonymous = (name: string) => name != '';\n"), [
                "rules/strict-equality/pass/compares-strictly.ts: the rule's verdict is fail, from compares-strictly.ts:1: name != '', not pass",
            ] ],
            [ 'a rule has rule.yml without applies.yml', () => rmSync(path('rules/strict-equality/applies.yml')), [
                'rules/strict-equality has rule.yml, but no applies.yml: a pattern rule has both, and a rule without patterns has README.md only',
            ] ],
        ])('%s', (_, breakIt, problems) => {
            breakIt();

            expect(read(root).validate()).toEqual(problems);
        });

        it('takes a rule without a rule.yml with no examples at all: it is documented, and not scored', () => {
            rmSync(path('rules/descriptive-names/pass'), { recursive: true });
            rmSync(path('rules/descriptive-names/fail'), { recursive: true });
            rmSync(path('rules/descriptive-names/n-a'), { recursive: true });

            expect(read(root).validate()).toEqual([]);
            expect(read(root).rules.get('descriptive-names')!.examples).toEqual([]);
        });

        it('still checks the examples a rule without a rule.yml has, so they can come back with a judge', () => {
            write('rules/descriptive-names/pass/notes.md', '');

            expect(read(root).validate()).toEqual([ "rules/descriptive-names/pass/notes.md isn't an example: one is a .ts file, or a directory with after/" ]);
        });

        it('still needs a pass/ and a fail/ example of a pattern rule, which are what its patterns are checked against', () => {
            rmSync(path('rules/strict-equality/pass'), { recursive: true });
            rmSync(path('rules/strict-equality/fail'), { recursive: true });

            expect(read(root).validate()).toEqual([
                'rules/strict-equality has no pass/ example: every pattern rule has at least one pass/ and one fail/',
                'rules/strict-equality has no fail/ example: every pattern rule has at least one pass/ and one fail/',
            ]);
        });

        it('lists every problem, in every file', () => {
            editJson(CASE_JSON, json => {
                json.kind = 7;
            });
            rmSync(path('rules/descriptive-names/README.md'));
            renameSync(path('rules/const-over-let/fail'), path('rules/const-over-let/pass/more'));

            expect(read(root).validate()).toEqual([
                `${ CASE_JSON }: kind is 7, not a string`,
                "rules/const-over-let/pass/more isn't an example: one is a .ts file, or a directory with after/",
                'rules/const-over-let has no fail/ example: every pattern rule has at least one pass/ and one fail/',
                'rules/descriptive-names/README.md is missing',
            ]);
        });

        it('reads a README with Windows line endings, as a checkout with core.autocrlf has it', () => {
            edit('rules/strict-equality/README.md', content => content.replaceAll('\n', '\r\n'));

            const specs = read(root);

            expect(specs.validate()).toEqual([]);
            expect(specs.rules.get('strict-equality')!.frontmatter?.followsTheProject).toBe('file');
        });

        it("isn't scored: the examples of a rule without patterns are only checked to be there", () => {
            write('rules/descriptive-names/pass/one-letter.ts', 'export const g = 1;\n');

            expect(read(root).validate()).toEqual([]);
        });
    });

    describe('validate', () => {

        /** The skills of a harness whose packages ship `files`, by their path in its node_modules, each with `content` */
        const shipping = (files: Record<string, string>) => {
            const filesystem = new MemoryFilesystem();
            for (const [ file, content ] of Object.entries(files)) {
                filesystem.writeFile(`/harness/node_modules/${ file }`, content);
            }
            return new InstalledSkills('/harness', filesystem);
        };
        const GREETINGS = '@example/greetings/skills/writing-greetings/SKILL.md';

        it('says what it checked, when the specs are valid, and the packages ship the skills their rules cite', () => {
            const logged: string[] = [];

            validateSpecs(FIXTURE, message => logged.push(message), shipping({ [GREETINGS]: '# Declaring values\n\n# Naming\n\n# Comparing values\n' }));

            expect(logged).toEqual([ `${ FIXTURE } is valid: 1 case, 1 project and 3 rules, with the patterns' 8 examples checked; 1 rule without a rule.yml isn't scored: descriptive-names` ]);
        });

        it("warns, after it says the specs are valid, of the sources of rules that the harness's packages don't ship, which is no failure: rules come before the skills that teach them", () => {
            const logged: string[] = [];

            validateSpecs(FIXTURE, message => logged.push(message), shipping({ [GREETINGS]: '# Declaring values\n\n# Comparing values\n' }));

            expect(logged).toEqual([
                expect.stringContaining(' is valid: '),
                "warning: 1 rule cites a skill file or section the packages don't ship: @example/greetings/writing-greetings/SKILL.md has no heading for #naming (descriptive-names)",
            ]);
        });

        it('warns of every rule whose source names a file no package ships', () => {
            const logged: string[] = [];

            validateSpecs(FIXTURE, message => logged.push(message), shipping({}));

            expect(logged.slice(1)).toEqual([
                "warning: 3 rules cite a skill file or section the packages don't ship: @example/greetings/writing-greetings/SKILL.md isn't shipped (const-over-let, descriptive-names, strict-equality)",
            ]);
        });

        it('fails with every problem, each with its file', () => {
            const root = mkdtempSync(join(tmpdir(), 'skill-evaluator-validate-'));
            try {
                cpSync(FIXTURE, root, { recursive: true });
                rmSync(join(root, 'rules', 'descriptive-names', 'README.md'));
                rmSync(join(root, 'cases', 'greet-a-visitor', 'prompt.md'));

                expect(() => validateSpecs(root, () => undefined)).toThrow([
                    `${ root } has 2 problems:`,
                    '  cases/greet-a-visitor/prompt.md is missing',
                    '  rules/descriptive-names/README.md is missing',
                ].join('\n'));
            }
            finally {
                rmSync(root, { recursive: true, force: true });
            }
        });
    });
});

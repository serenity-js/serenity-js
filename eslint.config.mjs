import markdown from '@eslint/markdown';
import stylisticPlugin from '@stylistic/eslint-plugin';
import eslintPluginMarkdownLinks from 'eslint-plugin-markdown-links';
import eslintPluginMocha from 'eslint-plugin-mocha';
import eslintPluginSimpleImportSort from 'eslint-plugin-simple-import-sort';
import eslintPluginUnicorn from 'eslint-plugin-unicorn';
import eslintPluginUnusedImports from 'eslint-plugin-unused-imports';
import tseslint from 'typescript-eslint';

export default tseslint.config(
    // Global ignores (replaces .eslintignore)
    {
        ignores: [
            '**/node_modules/**',
            '**/esm/**',
            '**/lib/**',
            '**/*.d.ts',
            'integration/**/examples/**/*.js',
            '**/target/**',
            // the skill evaluator's specs and fixtures: projects and reference solutions it scores, as they are
            'integration/skill-evaluator/specs/**',
            'integration/skill-evaluator/spec/fixtures/**',
        ],
    },

    // Base configuration for all TypeScript files, and the repository tools that Node.js runs as ES modules
    {
        files: ['**/*.ts', '**/*.tsx', 'bin/**/*.mts'],
        linterOptions: {
            reportUnusedDisableDirectives: 'warn',
        },
        languageOptions: {
            parser: tseslint.parser,
            parserOptions: {
                projectService: true,
            },
        },
        plugins: {
            '@typescript-eslint': tseslint.plugin,
            '@stylistic': stylisticPlugin,
            'mocha': eslintPluginMocha,
            'simple-import-sort': eslintPluginSimpleImportSort,
            'unused-imports': eslintPluginUnusedImports,
            'unicorn': eslintPluginUnicorn,
        },
        rules: {
            // ESLint recommended rules
            'no-unused-vars': 'off', // Handled by @typescript-eslint/no-unused-vars

            // Import sorting
            'simple-import-sort/imports': 'error',
            'simple-import-sort/exports': 'error',
            'sort-imports': 'off',

            // Unused imports
            'unused-imports/no-unused-imports': 'error',

            // Formatting
            'no-multiple-empty-lines': ['warn', { max: 1 }],

            // Stylistic rules (moved from @typescript-eslint in v8)
            '@stylistic/indent': ['error', 4, {
                MemberExpression: 'off',
                SwitchCase: 1,
            }],
            '@stylistic/quotes': ['error', 'single', {
                allowTemplateLiterals: 'always',
                avoidEscape: true,
            }],

            // TypeScript rules
            '@typescript-eslint/no-explicit-any': 'off',
            '@typescript-eslint/no-unused-vars': ['warn', {
                args: 'none',
                vars: 'all',
                varsIgnorePattern: '^.*_$',
            }],
            '@typescript-eslint/no-require-imports': 'off',

            // Mocha rules
            'mocha/no-exclusive-tests': 'error',
            'mocha/no-mocha-arrows': 'off',
            'mocha/no-setup-in-describe': 'off',

            // Unicorn rules
            'unicorn/empty-brace-spaces': 'off',
            'unicorn/switch-case-braces': ['error', 'avoid'],
            'unicorn/filename-case': ['error', {
                cases: {
                    kebabCase: true,
                    pascalCase: true,
                    camelCase: true,
                },
                ignore: [
                    '[a-z0-9_]+\\.spec\\.ts$',
                    '[a-z0-9_]+\\.steps\\.ts$',
                    'configure_serenity\\.ts',
                    'skip_hook\\.ts',
                    '^step_definitions$',
                    'API',
                    'AST',
                    'BDD',
                    'CLI',
                    'CSS',
                    'DTO',
                    'FS',
                    'GAV',
                    'HTTP',
                    'JSON',
                    'MDX',
                    'UI',
                    'WebdriverIO',
                ],
            }],
            'unicorn/import-style': ['error', {
                extendDefaultStyles: false,
                styles: {
                    path: { named: true, default: true, namespace: true },
                    util: { named: true, default: true, namespace: true },
                },
            }],
            'unicorn/no-array-for-each': 'off',
            'unicorn/no-array-reduce': 'off',
            'unicorn/no-array-callback-reference': 'off',
            'unicorn/no-static-only-class': 'off',
            'unicorn/numeric-separators-style': 'off',
            'unicorn/prefer-array-flat': 'off',
            'unicorn/prefer-object-from-entries': 'off',
            'unicorn/prefer-module': 'off',
            'unicorn/prefer-node-protocol': 'off',
            'unicorn/prefer-spread': 'off',
            'unicorn/name-replacements': ['error', {
                allowList: {
                    acc: true,
                    arg: true,
                    args: true,
                    Args: true,
                    ApplicationError: true,
                    attrs: true,
                    conf: true,
                    configuration: true,
                    ConfigurationError: true,
                    createProp: true,
                    ctx: true,
                    deps: true,
                    devtools: true,
                    doc: true,
                    Doc: true,
                    docString: true,
                    DocString: true,
                    e: true,
                    env: true,
                    err: true,
                    fn: true,
                    fnAttrs: true,
                    i: true,
                    obj: true,
                    Opts: true,
                    opts: true,
                    Param: true,
                    paramName: true,
                    params: true,
                    pathToTempFile: true,
                    pkg: true,
                    prop: true,
                    Prop: true,
                    Props: true,
                    props: true,
                    proto: true,
                    ProtractorParam: true,
                    Ref: true,
                    Refs: true,
                    ref: true,
                    refs: true,
                    repository: true,
                    temp: true,
                    Temp: true,
                    TempFileOutput: true,
                    TempFileOutputDescriptor: true,
                    TOC: true,
                    toc: true,
                    utils: true,
                    wdio: true,
                },
            }],
        },
    },

    // Additional rules for packages/** (stricter)
    {
        files: ['packages/**/*.ts'],
        rules: {
            '@typescript-eslint/explicit-module-boundary-types': ['error', {
                allowHigherOrderFunctions: true,
            }],
            '@typescript-eslint/consistent-type-imports': 'error',
        },
    },

    // Agent guidance: every relative link resolves, including links to headings
    {
        files: [
            'AGENTS.md',
            'CLAUDE.md',
            'docs/agents/**/*.md',
            '.agents/contributing-skills/**/*.md',
            'packages/*/skills/**/*.md',
        ],
        plugins: {
            markdown,
            'markdown-links': eslintPluginMarkdownLinks,
        },
        language: 'markdown/gfm',
        languageOptions: {
            frontmatter: 'yaml',
        },
        rules: {
            'markdown/no-missing-link-fragments': 'error',
            'markdown-links/no-missing-path': 'error',
        },
    },
);

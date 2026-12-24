import { expect } from 'chai';
import { given } from 'mocha-testdata';

import { affectedModules, baseOf, parseArguments } from '../affected-modules.mjs';

describe('affected-modules', () => {

    describe('affectedModules', () => {

        it('lists the modules with changed files, by the directory that holds them', () => {
            expect(affectedModules([
                'packages/core/src/index.ts',
                'integration/skill-evaluator/package.json',
                'examples/cucumber-rest/features/api.feature',
            ])).to.deep.equal({
                packages:       [ 'core' ],
                integration:    [ 'skill-evaluator' ],
                examples:       [ 'cucumber-rest' ],
            });
        });

        it('lists each module once, in alphabetical order', () => {
            expect(affectedModules([
                'packages/web/src/index.ts',
                'packages/core/src/index.ts',
                'packages/web/package.json',
            ])).to.deep.equal({
                packages:       [ 'core', 'web' ],
                integration:    [],
                examples:       [],
            });
        });

        given([
            { description: 'a file at the root of the repository',  file: 'pnpm-lock.yaml'               },
            { description: 'a workflow',                              file: '.github/workflows/main.yaml'  },
            { description: 'a file directly in packages/',            file: 'packages/README.md'           },
            { description: 'a directory with a similar name',         file: 'packages-old/core/index.ts'   },
        ]).
        it('ignores files outside the modules, such as', ({ file }) => {
            expect(affectedModules([ file ])).to.deep.equal({ packages: [], integration: [], examples: [] });
        });
    });

    describe('baseOf', () => {

        it('compares a pull request with the tip of its base branch, the first parent of the merge commit GitHub checks out', () => {
            expect(baseOf('pull_request', { before: 'abc123' })).to.equal('HEAD^1');
        });

        it('compares a push with the commit the branch pointed to before it', () => {
            expect(baseOf('push', { before: '0123456789abcdef0123456789abcdef01234567' })).to.equal('0123456789abcdef0123456789abcdef01234567');
        });

        given([
            { description: 'a push that creates the branch',  eventName: 'push',              event: { before: '0000000000000000000000000000000000000000' } },
            { description: 'a push without a before commit',  eventName: 'push',              event: {} },
            { description: 'a manually dispatched workflow',  eventName: 'workflow_dispatch', event: {} },
            { description: 'an unknown event',                eventName: '',                  event: {} },
        ]).
        it('has no base, so every module counts as affected, for', ({ eventName, event }) => {
            expect(baseOf(eventName, event)).to.equal(undefined);
        });
    });

    describe('parseArguments', () => {

        it('accepts a base, and compares it with HEAD', () => {
            expect(parseArguments([ 'origin/main' ])).to.deep.equal({ mode: 'range', base: 'origin/main', head: 'HEAD' });
        });

        it('accepts a base and a head', () => {
            expect(parseArguments([ 'origin/main', 'my-branch' ])).to.deep.equal({ mode: 'range', base: 'origin/main', head: 'my-branch' });
        });

        it('accepts --github, to work out the base from the GitHub Actions event', () => {
            expect(parseArguments([ '--github' ])).to.deep.equal({ mode: 'github' });
        });

        given([
            { description: 'no arguments',          argv: [] },
            { description: 'too many arguments',    argv: [ 'a', 'b', 'c' ] },
            { description: 'an unknown option',     argv: [ '--all' ] },
            { description: '--github with a base',  argv: [ '--github', 'origin/main' ] },
        ]).
        it('rejects', ({ argv }) => {
            expect(() => parseArguments(argv)).to.throw('usage: affected-modules <base> [<head>] | --github');
        });
    });
});

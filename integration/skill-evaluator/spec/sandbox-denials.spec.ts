import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { hostsBlockedBy, hostsBlockedIn, localServerUnreachableIn, overridesBehind, runsTheTests, SandboxDenial } from '../src/sandbox-denials.ts';

describe('a refusal of the sandbox', () => {

    // what npm printed in a recorded run, when Copilot's sandbox wouldn't let it read its own installation
    const npm = /Error: Cannot read package config [^\\"]*operation not permitted\./.exec(readFileSync(join(import.meta.dirname, 'fixtures', 'copilot-cli.npm-denied-its-installation.jsonl'), 'utf8'))![0];

    it.each([
        'npm test',
        'npm t',
        'npm run test',
        'npm run-script test -- --grep visitor',
        'pnpm test',
        'yarn test',
        'npx tsc --noEmit',
        'npx -y tsc',
        'tsc --noEmit',
        'npx mocha spec/greeter.spec.ts',
        'cross-env GREETINGS_API=http://127.0.0.1:4170/v4/ mocha',
        './node_modules/.bin/mocha',
        'cd /work/runs/c967713b && npm test 2>&1 | tail -20',
        'npm install && npx tsc --noEmit',
        'pnpm --filter greeter test',
        'npm --prefix app test',
        'npm -w greeter test',
        'npx -p typescript tsc',
        'npx cross-env GREETINGS_API=http://127.0.0.1:4170/v4/ mocha',
        'bash -c "npm test"',
        "sh -c 'npx tsc --noEmit'",
        'node node_modules/.bin/mocha',
        'npm run test:unit',
        'npm run typecheck',
        'pnpm tsc',
        'bun test',
        'pnpm -w test',
        'npm -p test',
        'bash -lc "npm test"',
        'yarn workspace greeter test',
        'node --import tsx node_modules/mocha/bin/mocha.js',
        'node node_modules/typescript/bin/tsc --noEmit',
        'node node_modules/typescript/bin/tsc -p tsconfig.json',
        'node node_modules/.bin/mocha -p',
        'node node_modules/mocha/bin/_mocha',
        'pnpm dlx cross-env GREETINGS_API=http://127.0.0.1:4170/v4/ mocha',
    ])("keeps the project's tests or type check from running when the command %s is refused", command => {
        expect(SandboxDenial.of(command, npm).keepsChecksFromRunning()).toBe(true);
    });

    it.each([
        "cat > /tmp/mock.js <<'EOF'\nrequire('http').createServer().listen(4999)\nEOF\nnode /tmp/mock.js",
        'git status --short',
        'npm install',
        'npm run lint',
        'ls ~/.npm',
        'echo npm test',
        'npm -w test install',
        'pnpm --filter test build',
        'npx tsx src/index.ts',
        'git commit -m "npm test"',
        'node test/mocha/server.js',
        'node -e mocha',
        'node --eval=1 node_modules/.bin/mocha',
        'node -pe 1 node_modules/.bin/mocha',
        'node -c node_modules/.bin/mocha',
        'node --check node_modules/.bin/mocha',
    ])("doesn't keep the project's tests or type check from running when the command %s is refused", command => {
        expect(SandboxDenial.of(command, 'zsh:1: operation not permitted: /tmp/mock.js').keepsChecksFromRunning()).toBe(false);
    });

    it("isn't the tests' when another command in the same shell call names what was refused, and the tests don't", () => {
        const mockAndTest = "cat > /tmp/mock.js <<'EOF'\nrequire('http').createServer().listen(4999)\nEOF\nnpm test 2>&1 | tail -20";

        expect(SandboxDenial.of(mockAndTest, 'zsh:1: operation not permitted: /tmp/mock.js').keepsChecksFromRunning()).toBe(false);
        expect(SandboxDenial.of('echo hi > /tmp/x && npm test', 'zsh:1: operation not permitted: /tmp/x').keepsChecksFromRunning()).toBe(false);
        expect(SandboxDenial.of("cd /tmp && cat > /tmp/mock.js <<'EOF'\nEOF\ncd /Users/me/p && npm test", 'zsh:1: operation not permitted: /tmp/mock.js').keepsChecksFromRunning()).toBe(false);
        expect(SandboxDenial.of(mockAndTest, npm).keepsChecksFromRunning()).toBe(true);
        expect(SandboxDenial.of(mockAndTest, 'Error: spawn EPERM').keepsChecksFromRunning()).toBe(true);
        expect(SandboxDenial.of('npm test --reporter-option output=/tmp/x.json; cat /tmp/x.json', "Error: EPERM: operation not permitted, open '/tmp/x.json'").keepsChecksFromRunning()).toBe(true);
    });

    it("is the tests' when another command names only where they ran, a directory above what was refused, or something near it", () => {
        const refused = (command: string, line: string) => SandboxDenial.of(command, line).keepsChecksFromRunning();

        expect(refused('cd /Users/me/p/tmp/a/b/c && npm test', "Error: EPERM: operation not permitted, open '/Users/me/p/tmp/a/b'")).toBe(true);
        expect(refused('cd /work/runs/x && npm test', "Error: EPERM: operation not permitted, open '/work/runs/x/reports/index.html'")).toBe(true);
        expect(refused('export TMPDIR=/tmp/foo && npm test', "Error: EPERM: operation not permitted, mkdir '/tmp/foo'")).toBe(true);
        expect(refused('npm test 2>&1 | tee /tmp/test.log', "Error: EPERM: operation not permitted, mkdtemp '/tmp/'")).toBe(true);
        expect(refused('cat coverage/tmp/x.json; npm test', "Error: EPERM: operation not permitted, open '/tmp/x.json'")).toBe(true);
        expect(refused('ls /tmp; npm test', "Error: EPERM: operation not permitted, open '/tmp/foo/x'")).toBe(true);
        expect(refused('find / -name x; npm test', "Error: EPERM: operation not permitted, open '/tmp/y'")).toBe(true);
        expect(refused('rm -rf /Users/me/p/coverage && npm test', "Error: EPERM: operation not permitted, open '/Users/me/p/coverage/tmp/c.json'")).toBe(true);
        expect(refused('mkdir -p /tmp/foo && TMPDIR=/tmp/foo npm test', "Error: EPERM: operation not permitted, mkdtemp '/tmp/foo/abc'")).toBe(true);
        expect(refused('cp -r . /tmp/work && cd /tmp/work && npm test', "Error: EPERM: operation not permitted, mkdir '/tmp/work/node_modules/.cache/ts-node'")).toBe(true);
        expect(refused('mkdir -p /tmp/proj && cd /tmp/proj && npx tsc', "error TS5033: Could not write file '/tmp/proj/lib/a.js': EPERM: operation not permitted")).toBe(true);
        expect(refused('cd /Users/me/p && mkdir -p /Users/me/p/sub/node_modules/.cache && cd sub && npm test', "Error: EPERM: operation not permitted, open '/Users/me/p/sub/node_modules/.cache/x'")).toBe(true);
    });

    it("isn't the tests' when another command writes the path that was refused from a script or an option's value", () => {
        const refused = (command: string, line: string) => SandboxDenial.of(command, line).keepsChecksFromRunning();

        expect(refused(`node -e "require('fs').writeFileSync('/tmp/mock.js','')" && npm test`, "Error: EPERM: operation not permitted, open '/tmp/mock.js'")).toBe(false);
        expect(refused(`python3 -c "open('/tmp/mock.js','w')"; npm test`, "PermissionError: [Errno 1] Operation not permitted: '/tmp/mock.js'")).toBe(false);
        expect(refused('node gen.js --out=/tmp/x.json && npm test', "Error: EPERM: operation not permitted, open '/tmp/x.json'")).toBe(false);
    });

    it("isn't the tests' when the directory they ran in can't be told, and another command makes the one refused", () => {
        const refused = (moves: string, directory: string) =>
            SandboxDenial.of(`${ moves } && mkdir -p ${ directory } && npm test`, `Error: EPERM: operation not permitted, open '${ directory }/x'`).keepsChecksFromRunning();

        expect(refused('cd /a/b && cd ..', '/a/w')).toBe(true);
        expect(refused('cd /a && cd -P c', '/a/c/w')).toBe(true);
        expect(refused('cd sub', '/x/sub/w')).toBe(false);
        expect(refused('cd /a && cd /b && cd -', '/b/w')).toBe(false);
        expect(refused('cd /a && cd', '/a/w')).toBe(false);
        expect(refused('cd /a && cd ~', '/a/~/w')).toBe(false);
        expect(refused('cd /a/b && cd $X/..', '/a/b/w')).toBe(false);
        expect(refused('cd /a && pushd c && popd', '/a/c/w')).toBe(false);
    });

    it("isn't the tests' when another command in a shell's -c names what was refused, as at the top", () => {
        expect(SandboxDenial.of("sh -c 'cat > /tmp/mock.js <<EOF\nEOF\nnpm test'", 'zsh:1: operation not permitted: /tmp/mock.js').keepsChecksFromRunning()).toBe(false);
    });

    it("is the tests' when it says no path, or a relative one, only when it's one of the refusals that stop a shell call", () => {
        const refused = (line: string) => SandboxDenial.of("cat > src/greeting.ts <<'EOF'\nEOF\nnpx tsc --noEmit", line).keepsChecksFromRunning();

        expect(refused("zsh:1: can't create temp file for here document: operation not permitted")).toBe(true);
        // as macOS's bash 3.2, and newer bash, say it
        expect(refused('bash: cannot create temp file for here document: Operation not permitted')).toBe(true);
        expect(refused('bash: line 1: cannot create temp file for here-document: Operation not permitted')).toBe(true);
        // a test's own title, or a refused connection, whose slashes are a route's or a URL's, not a path refused
        expect(refused('  ✔ answers 403 operation not permitted for /api/users')).toBe(false);
        expect(refused('Error: EPERM: operation not permitted, connect http://localhost:4170/x')).toBe(false);
        expect(refused('Error: connect http://localhost:4170/x: operation not permitted')).toBe(false);
        expect(refused('Error: connect http://localhost/x: operation not permitted')).toBe(false);
        // the paths the shell, node, npm, git and python say were refused
        expect(refused('zsh:1: operation not permitted: /Users/me/.npmrc')).toBe(true);
        expect(refused("PermissionError: [Errno 1] Operation not permitted: '/Users/me/.npmrc'")).toBe(true);
        expect(refused("fatal: unable to access '/Users/me/.gitconfig': Operation not permitted")).toBe(true);
        expect(refused('zsh:1: process substitution failed: operation not permitted')).toBe(true);
        expect(refused('Error: spawn EPERM')).toBe(true);
        expect(refused('zsh:kill:1: kill 4170 failed: operation not permitted')).toBe(false);
        expect(refused('✔ reports operation not permitted errors as the API does')).toBe(false);
        expect(refused("Error: EPERM: operation not permitted, open 'notes.md'")).toBe(false);
    });

    it("is the tests' when its command isn't known, so that a refusal in them isn't missed", () => {
        expect(SandboxDenial.of('', npm).keepsChecksFromRunning()).toBe(true);
    });

    it('is said by its line, and saved with its command, and whether it kept the checks from running', () => {
        const denial = SandboxDenial.of('npm test', npm);

        expect(denial.toString()).toBe(npm);
        expect(JSON.parse(JSON.stringify(denial))).toEqual({ command: 'npm test', line: npm, keepsChecksFromRunning: true });
    });
});

describe("a shell call that runs the project's tests", () => {

    it.each([
        'npm test',
        'npm test 2>&1 | tail -30',
        'npm run test:unit',
        'npx mocha spec/greeter.spec.ts',
        'BASE_API_URL=http://api.mathjs.org/v4/ timeout 50 npx mocha 2>&1 | tail -25',
        'cross-env GREETINGS_API=http://127.0.0.1:4170/v4/ mocha',
        'bash -lc "npm test"',
        'node node_modules/mocha/bin/_mocha',
    ])('is %s', command => {
        expect(runsTheTests(command)).toBe(true);
    });

    it.each([
        // as in a recorded run, whose agent type checked and linted, but didn't run the tests
        'npx tsc --noEmit',
        'npx eslint --config .eslintrc.js spec/math-js_api.spec.ts',
        'npm run typecheck',
        'git diff --check && git diff -- spec/math-js_api.spec.ts',
        'echo npm test',
    ])("isn't %s", command => {
        expect(runsTheTests(command)).toBe(false);
    });
});

describe('the hosts a sandbox blocked', () => {

    it("are those Kiro's network policy says it blocked, once each, as its tests said them in a recorded run", () => {
        expect(hostsBlockedIn([
            '      Received string: Blocked by Kiro sandbox network policy: api.mathjs.org',
            '  Error: Blocked by Kiro sandbox network policy: api.mathjs.org',
            'Blocked by Kiro sandbox network policy',
            '  1 passing',
        ])).toEqual([ 'api.mathjs.org' ]);
    });

    it("are none of the local API server's, whose block is its environment's doing, not the tests'", () => {
        expect(hostsBlockedIn([ 'Blocked by Kiro sandbox network policy: 127.0.0.1', 'Blocked by Kiro sandbox network policy: localhost', 'Blocked by Kiro sandbox network policy: LocalHost' ])).toEqual([]);
    });

    it('are none of a run whose tests reached only the local API server', () => {
        expect(hostsBlockedIn([ '  ✔ supports calculating a single expression', '  2 passing' ])).toEqual([]);
    });
});

describe("a test call's failure to reach the local API server", () => {

    it.each([
        [ 'Blocked by Kiro sandbox network policy: 127.0.0.1' ],
        [ 'Error: connect EPERM 127.0.0.1:4170 - Local (0.0.0.0:0)' ],
        [ 'Error: connect ECONNREFUSED 127.0.0.1:4170' ],
        [ 'FetchError: request to http://localhost:4170/v4/ failed, reason: connect ETIMEDOUT' ],
        [ 'Error: connect EACCES ::1:4170' ],
        [ 'Error: connect ECONNREFUSED [::1]:4170' ],
    ])('is what node, or a sandbox, says of it: %s', line => {
        expect(localServerUnreachableIn([ '1 failing', line ], 4170)).toBe(line);
    });

    it.each([
        [ 'Error: connect ECONNREFUSED 127.0.0.1:5432', 'another port' ],
        [ 'Error: connect ECONNREFUSED 127.0.0.1:41701', "a port the server's is the start of" ],
        [ 'Error: connect ECONNREFUSED 10.0.0.5:4170', 'another host, on the same port' ],
        [ 'Error: connect ECONNREFUSED fe80::1:4170', "a host whose address ends in the loopback's" ],
        [ '1) rejects EACCES at http://127.0.0.1:4170/v4/', 'a test whose title names an error and the server' ],
        [ 'Error: read ECONNRESET 127.0.0.1:4170', 'a connection that was made, then reset' ],
        [ 'Error: getaddrinfo ENOTFOUND api.mathjs.org', 'another host' ],
        [ 'Blocked by Kiro sandbox network policy: api.mathjs.org', "another host, which the sandbox blocked, as it's to" ],
        [ '✓ Apisitt sends a request to http://127.0.0.1:4170/v4/ (2ms)', 'a request that reached it' ],
    ])("isn't what's said of %s: %s", line => {
        expect(localServerUnreachableIn([ line ], 4170)).toBeUndefined();
    });
});

describe('the hosts a sandbox blocked a test call from reaching', () => {

    const copilot = "<sandbox is active and blocked this command's network access. Do not attempt workarounds.>";
    // as a project's replacements name the hosts the tests reach when the local API server's URL isn't given
    const fallbacks = [ 'BASE_API_URL=http://api.mathjs.org/v4/' ];

    it.each([
        [ 'Kiro, by the host it names', { command: 'npm test', output: [ 'Error: Blocked by Kiro sandbox network policy: api.mathjs.org' ] }, [ 'api.mathjs.org' ] ],
        [ 'Copilot, by the host the command names', { command: 'BASE_API_URL=http://127.0.0.1:4170/v4/ npx mocha', output: [ '1 failing', copilot ] }, [ '127.0.0.1' ] ],
        [ 'Copilot, by the host the output names, if the command names none', { command: 'npx mocha', output: [ 'FetchError: request to https://api.mathjs.org/v4/ failed', copilot ] }, [ 'api.mathjs.org' ] ],
        [ "Copilot, by the project's fallback, if neither names one, as in a recorded run", { command: 'npx mocha spec/calculation_jobs.spec.ts', output: [ '====', copilot ] }, [ 'api.mathjs.org' ] ],
    ])('are said by %s', (_, call, hosts) => {
        expect(hostsBlockedBy(call, fallbacks).map(({ host }) => host)).toEqual(hosts);
    });

    it("are an unnamed host when Copilot's sandbox blocked a call that names none, in a project that names no fallback", () => {
        expect(hostsBlockedBy({ command: 'npx mocha', output: [ copilot ] }, [])).toEqual([ { host: 'an unnamed host', line: copilot } ]);
    });

    it("are only the other hosts a Copilot call names when it names the local API server's too, which the sandbox lets the tests reach", () => {
        const call = { command: 'npm test', output: [ '> BASE_API_URL=http://127.0.0.1:4170/v4/ mocha', 'FetchError: request to https://api.mathjs.org/v4/ failed', copilot ] };

        expect(hostsBlockedBy(call, fallbacks).map(({ host }) => host)).toEqual([ 'api.mathjs.org' ]);
        expect(hostsBlockedBy({ command: 'BASE_API_URL=http://127.0.0.1:4170/v4/ npx mocha', output: [ copilot ] }, fallbacks).map(({ host }) => host)).toEqual([ '127.0.0.1' ]);
    });

    it.each([
        [ 'a bracketed IPv6 address, which is a loopback one', 'BASE_API_URL=http://[::1]:4170/v4/ npx mocha', [ '::1' ] ],
        [ "a URL's user", 'BASE_API_URL=http://user:secret@api.example.org/v4/ npx mocha', [ 'api.example.org' ] ],
        [ 'a host in capitals', 'BASE_API_URL=http://API.MATHJS.ORG/v4/ npx mocha', [ 'api.mathjs.org' ] ],
    ])("are read from a URL as a URL's host: %s", (_, command, hosts) => {
        expect(hostsBlockedBy({ command, output: [ copilot ] }, []).map(({ host }) => host)).toEqual(hosts);
    });

    it("are the local API server's when Copilot blocked the project's test script, which sends the tests there, and names no URL", () => {
        expect(hostsBlockedBy({ command: 'npm test 2>&1 | tail -30', output: [ '1 failing', copilot ] }, fallbacks).map(({ host }) => host)).toEqual([ '127.0.0.1' ]);
    });

    it("aren't named by a URL in the output that isn't a request's, such as npm's notice of a new version", () => {
        const notice = { command: 'npx mocha', output: [ 'npm notice Changelog: https://github.com/npm/cli/releases/tag/v12.2.3', copilot ] };

        expect(hostsBlockedBy(notice, fallbacks).map(({ host }) => host)).toEqual([ 'api.mathjs.org' ]);
    });

    it.each([
        [ 'a shell variable in a URL', 'BASE_API_URL=http://$HOST:3000/v4/ npx mocha', [ copilot ] ],
        [ "a shell variable's braces in a URL", 'BASE_API_URL=http://${API_HOST}:3000/v4/ npx mocha', [ copilot ] ],
        [ 'a test whose title says connect, and a URL its output names', 'npx mocha', [ '1) connects to the server', 'see http://docs.example.net/connect', copilot ] ],
        [ "a URL whose path is a failure's word", 'npx mocha', [ 'see http://docs.example.net/getaddrinfo', copilot ] ],
    ])("aren't named by %s", (_, command, output) => {
        expect(hostsBlockedBy({ command, output }, fallbacks).map(({ host }) => host)).toEqual([ 'api.mathjs.org' ]);
    });

    it.each([
        [ 'pnpm exec mocha' ], [ 'yarn mocha' ], [ 'npm exec mocha' ], [ 'npm run test:unit' ], [ 'bun test' ],
    ])("are the project's fallback, not the local API server's, when a package manager runs the tests without the test script: %s", command => {
        expect(hostsBlockedBy({ command, output: [ copilot ] }, fallbacks).map(({ host }) => host)).toEqual([ 'api.mathjs.org' ]);
    });

    it.each([ [ 'npm test' ], [ 'npm t' ], [ 'npm run test' ], [ 'pnpm test' ], [ 'yarn test' ], [ 'yarn workspace app test' ], [ 'bun run test' ] ])("are the local API server's when the test script ran: %s", command => {
        expect(hostsBlockedBy({ command, output: [ copilot ] }, fallbacks).map(({ host }) => host)).toEqual([ '127.0.0.1' ]);
    });

    it('are named by a URL the call exports before it runs the tests', () => {
        expect(hostsBlockedBy({ command: 'export BASE_API_URL=http://127.0.0.1:4170/v4/ && npx mocha', output: [ copilot ] }, fallbacks).map(({ host }) => host)).toEqual([ '127.0.0.1' ]);
    });

    it.each([
        [ 'npm install left-pad && npm test' ],
        [ 'curl -s https://example.org/x; npm test' ],
        [ 'git pull && npm test' ],
        [ 'npm install && npx mocha' ],
        [ 'curl -s https://example.org/x; npx mocha' ],
    ])("are an unnamed host, not the test script's or the project's fallback, when another command of the call could have been the one blocked: %s", command => {
        expect(hostsBlockedBy({ command, output: [ copilot ] }, fallbacks).map(({ host }) => host)).toEqual([ 'an unnamed host' ]);
    });

    it.each([
        [ 'BASE_API_URL=http://127.0.0.1:4170/v4/ npx mocha; curl https://example.org' ],
        [ 'BASE_API_URL=http://127.0.0.1:4170/v4/ npx mocha && npm install' ],
    ])("are an unnamed host, though the tests' command names the local API server's URL, when another command of the call could have been the one blocked: %s", command => {
        expect(hostsBlockedBy({ command, output: [ '2 passing', copilot ] }, fallbacks).map(({ host }) => host)).toEqual([ 'an unnamed host' ]);
    });

    it('are named by the failed request the output names, when another command of the call could have been the one blocked', () => {
        const call = { command: 'npx mocha; curl https://example.org', output: [ 'FetchError: request to https://api.mathjs.org/v4/ failed', copilot ] };

        expect(hostsBlockedBy(call, fallbacks).map(({ host }) => host)).toEqual([ 'api.mathjs.org' ]);
    });

    it.each([
        [ 'cd app && npm test 2>&1 | tail -30', [ '127.0.0.1' ] ],
        [ 'export CI=1 && npx tsc --noEmit && npm test', [ '127.0.0.1' ] ],
        [ 'bash -c "npm test"', [ '127.0.0.1' ] ],
        [ 'echo start; npx mocha', [ 'api.mathjs.org' ] ],
    ])("are still the test script's or the project's fallback when the other commands of the call reach no network: %s", (command, hosts) => {
        expect(hostsBlockedBy({ command, output: [ copilot ] }, fallbacks).map(({ host }) => host)).toEqual(hosts);
    });

    it("aren't named by a comment in the command", () => {
        expect(hostsBlockedBy({ command: 'npx mocha # as https://github.com/mochajs/mocha says', output: [ copilot ] }, fallbacks).map(({ host }) => host)).toEqual([ 'api.mathjs.org' ]);
    });

    it("are none of a call the sandbox didn't block", () => {
        expect(hostsBlockedBy({ command: 'BASE_API_URL=http://127.0.0.1:4170/v4/ npx mocha', output: [ '2 passing' ] }, fallbacks)).toEqual([]);
    });
});

describe('a refusal of a directory the call pointed elsewhere', () => {

    // a recorded run's npm test, with JOBS_DIR and RESULTS_DIR pointed at /tmp, whose mkdir the sandbox refused
    const command = 'npm test 2>&1 | tail -30; echo ---; JOBS_DIR=/tmp/x-jobs RESULTS_DIR=/tmp/x-results npm test 2>&1 | tail -30';
    const refused = SandboxDenial.of(command, "✖ ERROR: Error: EPERM: operation not permitted, mkdir '/tmp/x-jobs'");
    // the project's own directories, in the run's working copy, as its environment names them
    const environment = { JOBS_DIR: '/work/runs/398230f6/jobs', RESULTS_DIR: '/work/runs/398230f6/job-results' };

    it("is the agent's choice, by the variables the call's own assignments pointed at what was refused", () => {
        expect(overridesBehind(refused, environment)).toEqual([ { variable: 'JOBS_DIR', path: '/tmp/x-jobs' } ]);
    });

    it("isn't when the path is the one the project's own directories name", () => {
        const own = SandboxDenial.of('JOBS_DIR=/work/runs/398230f6/jobs npm test', "Error: EPERM: operation not permitted, mkdir '/work/runs/398230f6/jobs'");

        expect(overridesBehind(own, environment)).toEqual([]);
    });

    it("isn't when the call's assignments don't point at what was refused, nor at a directory it's in", () => {
        expect(overridesBehind(SandboxDenial.of('JOBS_DIR=/tmp/x-jobs npm test', "Error: EPERM: operation not permitted, open '/Users/user/.npmrc'"), environment)).toEqual([]);
        expect(overridesBehind(SandboxDenial.of('JOBS_DIR=/tmp/x npm test', "Error: EPERM: operation not permitted, mkdir '/tmp/x-jobs'"), environment)).toEqual([]);
    });

    it.each([
        [ "a variable that names none of the project's directories", 'UNUSED=/tmp npm test', "mkdir '/tmp/x-jobs'" ],
        [ 'the root directory', 'JOBS_DIR=/ npm test', "mkdir '/tmp/x-jobs'" ],
        [ "the project's own directory, spelled with a trailing slash", 'JOBS_DIR=/work/runs/398230f6/jobs/ npm test', "mkdir '/work/runs/398230f6/jobs'" ],
        [ "the project's own directory, under which the refused path is", 'JOBS_DIR=/work/runs/398230f6 npm test', "mkdir '/work/runs/398230f6/jobs'" ],
        [ 'a command other than the tests', 'JOBS_DIR=/tmp/x-jobs true; npm test', "mkdir '/tmp/x-jobs'" ],
    ])("isn't the agent's choice when the assignment is to %s", (_, command, refusal) => {
        expect(overridesBehind(SandboxDenial.of(command, `Error: EPERM: operation not permitted, ${ refusal }`), environment)).toEqual([]);
    });

    it('is read from cross-env and env as well as before the command', () => {
        expect(overridesBehind(SandboxDenial.of('npx cross-env JOBS_DIR=/tmp/x-jobs mocha', "Error: EPERM: operation not permitted, mkdir '/tmp/x-jobs'"), environment)).toEqual([ { variable: 'JOBS_DIR', path: '/tmp/x-jobs' } ]);
        expect(overridesBehind(SandboxDenial.of('env JOBS_DIR=/tmp/x-jobs npm test', "Error: EPERM: operation not permitted, mkdir '/tmp/x-jobs'"), environment)).toEqual([ { variable: 'JOBS_DIR', path: '/tmp/x-jobs' } ]);
    });

    it("isn't when the path refused is the project's own directory, spelled as the system resolves it", () => {
        const resolved = { JOBS_DIR: '/var/folders/x/T/work/runs/398230f6/jobs' };
        const own = SandboxDenial.of('JOBS_DIR=/tmp/x-jobs npm test', "Error: EPERM: operation not permitted, mkdir '/private/var/folders/x/T/work/runs/398230f6/jobs'");

        expect(overridesBehind(own, resolved)).toEqual([]);
        expect(overridesBehind(SandboxDenial.of('JOBS_DIR=/private/var/folders/x/T/work/runs/398230f6/jobs npm test', "Error: EPERM: operation not permitted, mkdir '/private/var/folders/x/T/work/runs/398230f6/jobs'"), resolved)).toEqual([]);
    });

    it("is the agent's choice whichever way the system spells the directory its assignment pointed at", () => {
        const spelled = SandboxDenial.of('JOBS_DIR=/tmp/x-jobs npm test', "Error: EPERM: operation not permitted, mkdir '/private/tmp/x-jobs'");

        expect(overridesBehind(spelled, environment)).toEqual([ { variable: 'JOBS_DIR', path: '/tmp/x-jobs' } ]);
    });

    it('is told by every path the whole line refuses, though the harness says the line cut short', () => {
        const long = `Error: EPERM: operation not permitted, mkdir '/tmp/x-jobs'${ ' '.repeat(300) }Error: EPERM: operation not permitted, open '/Users/user/.npmrc'`;

        expect(overridesBehind(SandboxDenial.of('JOBS_DIR=/tmp/x-jobs npm test', long), environment)).toEqual([]);
    });

    it('is in a directory one of them points at', () => {
        const nested = SandboxDenial.of('RESULTS_DIR=/tmp/x-results npm test', "Error: EPERM: operation not permitted, open '/tmp/x-results/2.txt'");

        expect(overridesBehind(nested, environment)).toEqual([ { variable: 'RESULTS_DIR', path: '/tmp/x-results' } ]);
    });
});

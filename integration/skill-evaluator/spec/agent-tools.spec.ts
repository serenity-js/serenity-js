import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { nodeToolLookup, ToolDirectories, ToolFinder } from '../src/agent-tools.ts';

describe("the tools the agents' shell commands run", () => {

    let root: string;
    let home: string;

    const executable = (path: string) => {
        mkdirSync(join(path, '..'), { recursive: true });
        writeFileSync(path, '#!/bin/sh\n');
        chmodSync(path, 0o755);
    };

    beforeEach(() => {
        root = realpathSync(mkdtempSync(join(tmpdir(), 'skill-evaluator-tools-')));
        home = join(root, 'home');
        // Node.js installed with nvm, in the user's home directory, with npm and npx linked into its bin
        const node = join(home, '.nvm', 'versions', 'node', 'v24.11.0');
        executable(join(node, 'bin', 'node'));
        executable(join(node, 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'));
        executable(join(node, 'lib', 'node_modules', 'npm', 'bin', 'npx-cli.js'));
        symlinkSync('../lib/node_modules/npm/bin/npm-cli.js', join(node, 'bin', 'npm'));
        symlinkSync('../lib/node_modules/npm/bin/npx-cli.js', join(node, 'bin', 'npx'));
        // another tool in the home directory, which the agents' sandboxes close, and the system's tools, outside it
        executable(join(home, '.sdkman', 'candidates', 'java', 'current', 'bin', 'java'));
        executable(join(root, 'usr', 'bin', 'git'));
    });
    afterEach(() => rmSync(root, { recursive: true, force: true }));

    const pathOf = (...entries: string[]) => entries.join(':');
    const nvm = () => join(home, '.nvm', 'versions', 'node', 'v24.11.0');

    it("are the bin and lib/node_modules of node's installation, which npm and npx are in, as they are on PATH", () => {
        const path = pathOf(join(home, '.sdkman', 'candidates', 'java', 'current', 'bin'), join(nvm(), 'bin'), join(root, 'usr', 'bin'));

        expect(new ToolFinder(nodeToolLookup()).find({ PATH: path, HOME: home }).directories).toEqual([ join(nvm(), 'bin'), join(nvm(), 'lib', 'node_modules') ]);
    });

    it('take in the directory on PATH a tool is linked from, where its installation is elsewhere', () => {
        const shims = join(home, '.local', 'shims');
        mkdirSync(shims, { recursive: true });
        for (const command of [ 'node', 'npm', 'npx' ]) {
            symlinkSync(join(nvm(), 'bin', command), join(shims, command));
        }

        expect(new ToolFinder(nodeToolLookup()).find({ PATH: pathOf(shims, join(root, 'usr', 'bin')), HOME: home }).directories).toEqual([ shims, join(nvm(), 'bin'), join(nvm(), 'lib', 'node_modules') ]);
    });

    it("give the agents' PATH a tool's directory as it resolves, where PATH reaches it through a link, as fnm's does", () => {
        // fnm puts ~/.local/state/fnm_multishells/<shell>/bin on PATH, where <shell> is a link to the installation
        const multishells = join(home, '.local', 'state', 'fnm_multishells');
        mkdirSync(multishells, { recursive: true });
        symlinkSync(nvm(), join(multishells, '1234_5678'));
        const shell = join(multishells, '1234_5678', 'bin');

        const tools = new ToolFinder(nodeToolLookup()).find({ PATH: pathOf(shell, join(root, 'usr', 'bin')), HOME: home });

        expect(tools.directories).toEqual([ shell, join(nvm(), 'bin'), join(nvm(), 'lib', 'node_modules') ]);
        expect(tools.pathFrom(pathOf(shell, join(home, '.cargo', 'bin'), '/usr/bin'))).toBe(pathOf(join(nvm(), 'bin'), '/usr/bin'));
    });

    it("locate a command where the first of PATH's directories that has it has it, without resolving its links", () => {
        const path = pathOf(join(home, '.sdkman', 'candidates', 'java', 'current', 'bin'), 'bin', join(nvm(), 'bin'), join(root, 'usr', 'bin'));

        expect(new ToolFinder(nodeToolLookup()).locate('npm', { PATH: path })).toBe(join(nvm(), 'bin', 'npm'));
        expect(new ToolFinder(nodeToolLookup()).locate('kiro-cli', { PATH: path })).toBeUndefined();
    });

    it('are none of a command that is not on PATH', () => {
        expect(new ToolFinder(nodeToolLookup()).find({ PATH: join(root, 'usr', 'bin'), HOME: home }).directories).toEqual([]);
    });

    it("leave out of an agent's PATH the directories that are neither the system's nor the tools', and those that aren't absolute", () => {
        const tools = ToolDirectories.of([ nvm() ], home);
        const path = pathOf(join(home, '.sdkman', 'candidates', 'java', 'current', 'bin'), join(nvm(), 'bin'), 'node_modules/.bin', join(root, 'usr', 'bin'), home, '/bin');

        expect(tools.pathFrom(path)).toBe(pathOf(join(nvm(), 'bin'), '/bin'));
    });

    it("keep only the system's directories of an agent's PATH, when the host names no home directory, and no tool is found", () => {
        expect(new ToolFinder(nodeToolLookup()).find({ PATH: pathOf(join(home, 'bin'), 'bin', '/bin') }).pathFrom(pathOf(join(home, 'bin'), 'bin', '/bin'))).toBe('/bin');
    });

    it("never take in the user's home directory, a directory it's in, or /, but the parts of an installation in it that the tools need", () => {
        // n, with N_PREFIX=$HOME, installs node in ~/bin, and a system's node in /bin, so their installations are the home directory and /
        executable(join(home, 'bin', 'node'));
        executable(join(root, 'bin', 'node'));

        expect(ToolDirectories.of([ join(home, 'bin'), home, root, '/' ], home).directories).toEqual([ join(home, 'bin') ]);
        expect(new ToolFinder(nodeToolLookup()).find({ PATH: pathOf(join(home, 'bin'), '/usr/bin'), HOME: home }, [ 'node' ]).directories).toEqual([ join(home, 'bin'), join(home, 'lib', 'node_modules') ]);
        expect(new ToolFinder(nodeToolLookup()).find({ PATH: pathOf(join(root, 'bin'), '/usr/bin'), HOME: home }, [ 'node' ]).directories).toEqual([ join(root, 'bin'), join(root, 'lib', 'node_modules') ]);
    });

    it("take in, and give the agents' PATH, the directory a tool's PATH directory links to, where its tools link elsewhere again", () => {
        const target = join(home, '.tools', 'bin');
        mkdirSync(target, { recursive: true });
        symlinkSync(join(nvm(), 'bin', 'node'), join(target, 'node'));
        symlinkSync(target, join(home, 'bin'));

        const tools = new ToolFinder(nodeToolLookup()).find({ PATH: pathOf(join(home, 'bin'), '/usr/bin'), HOME: home }, [ 'node' ]);

        expect(tools.directories).toEqual([ join(home, 'bin'), join(nvm(), 'bin'), join(nvm(), 'lib', 'node_modules'), target ]);
        expect(tools.pathFrom(pathOf(join(home, 'bin'), '/usr/bin'))).toBe(pathOf(target, '/usr/bin'));
    });

    it('never take in the home directory where HOME reaches it through a link, or as the account has it, where HOME is another', () => {
        // n, with N_PREFIX=$HOME, in a home directory HOME names through a link, as /tmp is one to /private/tmp on macOS
        const real = join(root, 'real', 'home');
        executable(join(real, 'bin', 'node'));
        symlinkSync(real, join(root, 'linked'));
        const lookup = { ...nodeToolLookup(), userHome: () => join(root, 'account') };

        const linked = new ToolFinder(lookup).find({ PATH: pathOf(join(root, 'linked', 'bin'), '/usr/bin'), HOME: join(root, 'linked') }, [ 'node' ]);
        expect(linked.directories).toEqual([ join(root, 'linked', 'bin'), join(real, 'bin'), join(real, 'lib', 'node_modules') ]);
        expect(linked.pathFrom(pathOf(join(real, '.cargo', 'bin'), join(root, 'linked', 'bin'), '/usr/bin'))).toBe(pathOf(join(real, 'bin'), '/usr/bin'));

        executable(join(root, 'account', 'bin', 'node'));
        const elsewhere = new ToolFinder(lookup).find({ PATH: pathOf(join(root, 'account', 'bin'), '/usr/bin'), HOME: join(root, 'other') }, [ 'node' ]);
        expect(elsewhere.directories).toEqual([ join(root, 'account', 'bin'), join(root, 'account', 'lib', 'node_modules') ]);
        expect(elsewhere.pathFrom(pathOf(join(root, 'account', '.cargo', 'bin'), '/usr/bin'))).toBe('/usr/bin');
    });

    it("never take in a directory on PATH that links to the home directory, or to a directory it's in", () => {
        mkdirSync(join(root, 'opt'));
        symlinkSync(home, join(root, 'opt', 'h'));
        symlinkSync(root, join(root, 'opt', 'r'));
        executable(join(home, 'node'));
        executable(join(root, 'node'));

        expect(new ToolFinder(nodeToolLookup()).find({ PATH: join(root, 'opt', 'h'), HOME: home }, [ 'node' ]).directories).toEqual([]);
        expect(new ToolFinder(nodeToolLookup()).find({ PATH: join(root, 'opt', 'r'), HOME: home }, [ 'node' ]).directories).toEqual([]);
    });

    it("take in only bin and lib/node_modules of an installation that's a directory many tools share, such as ~/.local", () => {
        executable(join(home, '.local', 'bin', 'node'));

        expect(new ToolFinder(nodeToolLookup()).find({ PATH: join(home, '.local', 'bin'), HOME: home }, [ 'node' ]).directories)
            .toEqual([ join(home, '.local', 'bin'), join(home, '.local', 'lib', 'node_modules') ]);
    });

    it("find the tools when the account's home directory can't be looked up, as in a container without the account", () => {
        const lookup = { ...nodeToolLookup(), userHome: () => {
            throw new Error('uv_os_get_passwd returned ENOENT');
        } };

        expect(new ToolFinder(lookup).find({ PATH: join(nvm(), 'bin'), HOME: home }, [ 'node' ]).directories).toEqual([ join(nvm(), 'bin'), join(nvm(), 'lib', 'node_modules') ]);
    });

    it("take in only the directory of a tool that isn't in an installation of its own, such as a version manager's shim", () => {
        // mise links node to its own executable, in ~/.local/bin, which is no installation of node's
        executable(join(home, '.local', 'bin', 'mise'));
        const shims = join(home, '.local', 'share', 'mise', 'shims');
        mkdirSync(shims, { recursive: true });
        symlinkSync(join(home, '.local', 'bin', 'mise'), join(shims, 'node'));

        expect(new ToolFinder(nodeToolLookup()).find({ PATH: pathOf(shims, '/usr/bin'), HOME: home }, [ 'node' ]).directories).toEqual([ shims, join(home, '.local', 'bin') ]);
    });

    it("compare PATH's directories with the home directory as they resolve, so that a doubled or trailing slash doesn't keep one in", () => {
        const tools = ToolDirectories.of([ nvm() ], `${ home }/`);

        expect(tools.pathFrom(pathOf(`${ root }//home/.sdkman/candidates/java/current/bin`, `${ home }/.local/bin/`, `${ nvm() }/bin/`, '/usr/bin'))).toBe(pathOf(`${ nvm() }/bin/`, '/usr/bin'));
    });

    it("keep only the system's directories of an agent's PATH, and the tools', when the home directory is /", () => {
        expect(ToolDirectories.of([ '/opt/node' ], '/').pathFrom(pathOf('/opt/node/bin', 'bin', '/opt/other/bin', '/usr/bin', '/bin'))).toBe(pathOf('/opt/node/bin', '/usr/bin', '/bin'));
        expect(ToolDirectories.of([], [ '/', '/home/user' ]).pathFrom(pathOf('/home/user/bin', '/usr/bin'))).toBe('/usr/bin');
    });

    it("give an agent only the system's directories and the tools', as PATH has them, so that a command it lacks reads as missing", () => {
        // zsh says "operation not permitted: timeout" for a command it can't find, when a directory on PATH is closed,
        // as macOS's /etc/paths.d names /pkg/env/global/bin, and as Ghostty puts its own on PATH
        const tools = ToolDirectories.of([ nvm() ], home);
        const path = pathOf('/pkg/env/global/bin', join(nvm(), 'bin'), '/usr/local/bin', '/System/Cryptexes/App/usr/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin', '/opt/homebrew/bin', '/Applications/Ghostty.app/Contents/MacOS');

        expect(tools.pathFrom(path)).toBe(pathOf(join(nvm(), 'bin'), '/usr/local/bin', '/System/Cryptexes/App/usr/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'));
    });

    it("keep a tool's directory beside the home directory whose name starts with it", () => {
        expect(ToolDirectories.of([ `${ home }-tools` ], home).pathFrom(pathOf(`${ home }-tools/bin`, join(home, 'bin')))).toBe(`${ home }-tools/bin`);
    });
});

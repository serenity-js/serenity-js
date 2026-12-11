import { describe, expect, it } from 'vitest';

import { harnessSkillDirectories } from '../src/harness-skills.ts';
import { ShellCommand } from '../src/shell-command.ts';
import { SkillDirectories } from '../src/skill-directories.ts';

describe('SkillDirectories', () => {

    const agents = [ { skills: { reads: [ '.kiro/skills' ] } }, { skills: { reads: [ '.github/skills', '.agents/skills' ] } } ];
    const directories = SkillDirectories.readBy(agents, [ '@serenity-js/core' ]);

    it("are the directories the agents read skills from, and each packed package's own skills/, in node_modules", () => {
        expect(directories.roots).toEqual([ '.kiro/skills', '.github/skills', '.agents/skills', 'node_modules/@serenity-js/core/skills' ]);
    });

    it("are, for the harness, the ones its agents' adapters declare, and the skills/ of every package it packs", () => {
        expect(harnessSkillDirectories().roots).toEqual([
            '.kiro/skills', '.github/skills', '.agents/skills', '.claude/skills',
            ...[ 'assertions', 'console-reporter', 'core', 'html-reporter', 'mocha', 'rest' ].map(name => `node_modules/@serenity-js/${ name }/skills`),
        ]);
    });

    it.each([
        [ '/runs/x/.kiro/skills/serenity-js-screenplay/references/tasks.md', 'serenity-js-screenplay/references/tasks.md' ],
        [ '.github/skills/serenity-js-writing-tasks/SKILL.md', 'serenity-js-writing-tasks/SKILL.md' ],
        [ 'C:\\runs\\x\\.agents\\skills\\serenity-js-writing-tasks\\SKILL.md', 'serenity-js-writing-tasks/SKILL.md' ],
        [ '/runs/x/node_modules/@serenity-js/core/skills/serenity-js-screenplay/SKILL.md', 'serenity-js-screenplay/SKILL.md' ],
    ])('finds the skill file %s leads to', (path, expected) => {
        expect(directories.fileIn(path)).toBe(expected);
    });

    it.each([
        [ 'a directory no agent reads skills from', '/runs/x/.cursor/skills/serenity-js-writing-tasks/SKILL.md' ],
        [ "a package that isn't packed", '/runs/x/node_modules/@serenity-js/web/skills/serenity-js-web/SKILL.md' ],
        [ 'a skill directory itself', '/runs/x/.kiro/skills/serenity-js-screenplay' ],
        [ "a skill's file that isn't Markdown", '/runs/x/.kiro/skills/serenity-js-screenplay/examples/task.ts' ],
    ])('finds none in %s', (_, path) => {
        expect(directories.fileIn(path)).toBeUndefined();
    });

    it('finds every skill file a text names, in its order', () => {
        expect(directories.filesIn('cat .kiro/skills/a/SKILL.md .agents/skills/b/references/c.md'))
            .toEqual([ 'a/SKILL.md', 'b/references/c.md' ]);
    });

    it('says which skill file a path is, and that a path that only starts with one is none', () => {
        expect(directories.fileAt('/work/run/.kiro/skills/a/references/b.md')).toBe('a/references/b.md');
        expect(directories.fileAt('.github\\skills\\a\\SKILL.md')).toBe('a/SKILL.md');
        expect(directories.fileAt('.kiro/skills/a/SKILL.md.bak')).toBeUndefined();
        expect(directories.fileAt('src/a.md')).toBeUndefined();
    });

    it('finds the skill files a shell command reads, from the directory it runs in', () => {
        expect(directories.filesReadBy(ShellCommand.parse('cd .kiro/skills/a && cat SKILL.md references/b.md'), '/work')).toEqual([ 'a/SKILL.md', 'a/references/b.md' ]);
    });
});

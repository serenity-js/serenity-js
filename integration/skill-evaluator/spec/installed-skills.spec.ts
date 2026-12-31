import { describe, expect, it } from 'vitest';

import { InstalledSkills } from '../src/installed-skills.ts';
import { MemoryFilesystem } from './memory-filesystem.ts';

describe("the skills a prepared project's packages ship", () => {

    const project = '/work/projects/with-skills';
    const filesystem = (...files: string[]) => {
        const memory = new MemoryFilesystem();
        files.forEach(file => memory.writeFile(`${ project }/node_modules/${ file }`, '# a skill\n'));
        return memory;
    };

    it("are the skill files a case needs that the project's packages have installed, in their skills/", () => {
        const installed = new InstalledSkills(project, filesystem('@serenity-js/core/skills/serenity-js-screenplay/SKILL.md', 'greetings/skills/writing-greetings/SKILL.md'));

        expect(installed.missingOf([ '@serenity-js/core/serenity-js-screenplay/SKILL.md', 'greetings/writing-greetings/SKILL.md' ])).toEqual([]);
    });

    it("name each file a case needs that isn't installed, as the case names it, whether its skill isn't there or only the file", () => {
        const installed = new InstalledSkills(project, filesystem('@serenity-js/core/skills/serenity-js-screenplay/SKILL.md'));

        expect(installed.missingOf([
            '@serenity-js/core/serenity-js-screenplay/SKILL.md',
            '@serenity-js/core/serenity-js-screenplay/references/tasks.md',
            '@serenity-js/mocha/serenity-js-writing-tests/SKILL.md',
        ])).toEqual([
            '@serenity-js/core/serenity-js-screenplay/references/tasks.md',
            '@serenity-js/mocha/serenity-js-writing-tests/SKILL.md',
        ]);
    });

    it('name a file the case lists twice once', () => {
        const installed = new InstalledSkills(project, filesystem());

        expect(installed.missingOf([ 'greetings/writing-greetings/SKILL.md', 'greetings/writing-greetings/SKILL.md' ])).toEqual([ 'greetings/writing-greetings/SKILL.md' ]);
    });

    it('read a skill file the project ships, as it is, and say nothing of one it does not', () => {
        const memory = new MemoryFilesystem();
        memory.writeFile(`${ project }/node_modules/@serenity-js/core/skills/serenity-js-screenplay/SKILL.md`, '# Screenplay\n');
        const installed = new InstalledSkills(project, memory);

        expect(installed.contentsOf('@serenity-js/core/serenity-js-screenplay/SKILL.md')).toBe('# Screenplay\n');
        expect(installed.contentsOf('@serenity-js/core/serenity-js-screenplay/references/tasks.md')).toBeUndefined();
        expect(installed.contentsOf('not-a-skill-file')).toBeUndefined();
    });

    it('name a file that leads out of the package with .. as one the project does not ship, whatever is there', () => {
        const memory = filesystem('@serenity-js/core/skills/serenity-js-screenplay/SKILL.md');
        memory.writeFile(`${ project }/node_modules/secret.md`, '# secret\n');
        const installed = new InstalledSkills(project, memory);

        expect(installed.missingOf([ '@serenity-js/core/serenity-js-screenplay/../../../secret.md' ])).toEqual([ '@serenity-js/core/serenity-js-screenplay/../../../secret.md' ]);
        expect(installed.contentsOf('@serenity-js/core/serenity-js-screenplay/../../../secret.md')).toBeUndefined();
    });
});

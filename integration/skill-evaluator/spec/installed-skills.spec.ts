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

    it("don't include a file whose path leads out of its package's skills/, whatever is there", () => {
        // each of them there, as the path leads to, outside the package's skills/
        const files = filesystem('@serenity-js/core/package.json', 'skills/core/package.json');
        files.writeFile(`${ project }/skills/screenplay/SKILL.md`, '# out of node_modules\n');
        const installed = new InstalledSkills(project, files);

        const out = [ '@serenity-js/core/serenity-js-screenplay/../../package.json', '@serenity-js/core/../package.json', '../screenplay/SKILL.md', '@serenity-js/../core/package.json' ];

        expect(installed.missingOf(out)).toEqual(out);
    });
});

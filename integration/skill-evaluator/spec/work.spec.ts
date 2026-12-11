import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { Work } from '../src/work.ts';

describe('the work directory', () => {

    const work = new Work('/work');

    it("keeps each run's working copy and homes apart, by the run's id", () => {
        expect(work.run('a1b2c3d4')).toBe(join('/work', 'runs', 'a1b2c3d4'));
        expect(work.run('e5f6a7b8')).toBe(join('/work', 'runs', 'e5f6a7b8'));
        expect(work.homes('a1b2c3d4')).toBe(join('/work', 'homes', 'a1b2c3d4'));
        expect(work.homes('e5f6a7b8')).toBe(join('/work', 'homes', 'e5f6a7b8'));
    });

    it("keeps the harness's repositories of the runs apart from their working copies", () => {
        expect(work.repositories).toBe(join('/work', 'repositories'));
    });

    it("shares npm's cache between the runs", () => {
        expect(work.npmCache).toBe(join('/work', 'npm-cache'));
    });

    it("keeps each project, with and without the skills, next to the template's archive it's made from", () => {
        expect(work.project('with-skills')).toEqual({
            project: join('/work', 'projects', 'with-skills', 'project'),
            templateArchive: join('/work', 'projects', 'with-skills', 'template.tar'),
        });
        expect(work.project('without-skills').project).toBe(join('/work', 'projects', 'without-skills', 'project'));
    });

    it('keeps the packed tarballs and those without their skills apart', () => {
        expect(work.tarballs('packed')).toBe(join('/work', 'tarballs', 'packed'));
        expect(work.tarballs('without-skills')).toBe(join('/work', 'tarballs', 'without-skills'));
    });

    it("checks each case's reference solution in a directory of its own", () => {
        expect(work.reference('greet-a-visitor')).toBe(join('/work', 'references', 'greet-a-visitor'));
    });
});

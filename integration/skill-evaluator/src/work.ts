// The work directory, --work: the tarballs, the projects, and each run's working copy and homes, outside any
// repository, so the agents find no other project's configuration. The only code that knows its layout.
import { join } from 'node:path';

/** The two projects the runs and the checks start from: with the skills the packages ship linked, and without them */
export type ProjectName = 'with-skills' | 'without-skills';

export class Work {

    readonly directory: string;

    constructor(directory: string) {
        this.directory = directory;
    }

    /** A run's working copy, which the agent works in */
    run(id: string): string {
        return join(this.directory, 'runs', id);
    }

    /** A run's homes: its HOME, and each agent's home */
    homes(id: string): string {
        return join(this.directory, 'homes', id);
    }

    /** The harness's repositories of the runs' working copies, outside them, which the runs' diffs come from */
    get repositories(): string {
        return join(this.directory, 'repositories');
    }

    /** npm's cache, which every agent's run shares */
    get npmCache(): string {
        return join(this.directory, 'npm-cache');
    }

    /** The template's project, with the packages installed with their skills or without, and the template's archive it's made from */
    project(name: ProjectName): { project: string, templateArchive: string } {
        const directory = join(this.directory, 'projects', name);
        return { project: join(directory, 'project'), templateArchive: join(directory, 'template.tar') };
    }

    /** The tarballs packed from the clone, `packed`, or those repacked without their skills, `without-skills` */
    tarballs(name: string): string {
        return join(this.directory, 'tarballs', name);
    }

    /** Where check-references checks a case's reference solution */
    reference(name: string): string {
        return join(this.directory, 'references', name);
    }
}

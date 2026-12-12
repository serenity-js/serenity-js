// The skills a prepared project's packages ship, as they're installed in its node_modules: what a case's loading can
// be scored against. A case that needs a file no package ships, such as a skill a package is still to have, can't be
// failed for not reading it.
import { join } from 'node:path';

import type { Filesystem } from './filesystem.ts';

/** A skill's file, as a case names it: <package>/<skill>/<path>, the package with its scope, if it has one */
const SKILL_FILE = /^((?:@[\w.-]+\/)?[\w.-]+)\/([\w.-]+)\/(.+)$/;

export class InstalledSkills {

    private readonly project: string;
    private readonly filesystem: Pick<Filesystem, 'exists'>;

    /** The skills installed in `project`, a prepared project, read through `filesystem` */
    constructor(project: string, filesystem: Pick<Filesystem, 'exists'>) {
        this.project = project;
        this.filesystem = filesystem;
    }

    /**
     * The files of `needed`, as a case names them, that the project's packages don't ship: those not in their
     * package's `skills/`, in node_modules, and any whose path leads out of it, whatever is there; each once
     */
    missingOf(needed: readonly string[]): string[] {
        return [ ...new Set(needed) ].filter(file => {
            const [ , packageName, skill, path ] = SKILL_FILE.exec(file) ?? [];
            if (path === undefined || [ ...packageName.split('/'), skill, ...path.split('/') ].some(segment => segment === '.' || segment === '..')) {
                return true;
            }
            return ! this.filesystem.exists(join(this.project, 'node_modules', packageName, 'skills', skill, path));
        });
    }
}

// The skills a prepared project's packages ship, as they're installed in its node_modules: what a case's loading can
// be scored against. A case that needs a file no package ships, such as a skill a package is still to have, can't be
// failed for not reading it.
import { join } from 'node:path';

import type { Filesystem } from './filesystem.ts';

/** A skill's file, as a case names it: <package>/<skill>/<path>, the package with its scope, if it has one */
const SKILL_FILE = /^((?:@[\w.-]+\/)?[\w.-]+)\/([\w.-]+)\/(.+)$/;

export class InstalledSkills {

    private readonly project: string;
    private readonly filesystem: Pick<Filesystem, 'exists' | 'readFile'>;

    /** The skills installed in `project`, a prepared project, or a harness, whose node_modules hold its packages, read through `filesystem` */
    constructor(project: string, filesystem: Pick<Filesystem, 'exists' | 'readFile'>) {
        this.project = project;
        this.filesystem = filesystem;
    }

    /**
     * The files of `needed`, as a case names them, that the project's packages don't ship: those not in their
     * package's `skills/`, in node_modules; each once. A case names no path that leads out of it: specs.ts refuses one
     */
    missingOf(needed: readonly string[]): string[] {
        return [ ...new Set(needed) ].filter(file => {
            const location = this.locate(file);
            return location === undefined || ! this.filesystem.exists(location);
        });
    }

    /** The contents of a skill file, as a case names it, or `undefined` when the project's packages don't ship it, or it can't be read, as a directory can't */
    contentsOf(file: string): string | undefined {
        const location = this.locate(file);
        try {
            return location === undefined ? undefined : this.filesystem.readFile(location);
        }
        catch {
            return undefined;
        }
    }

    /** Where a skill file is in the project, or `undefined` when `file` isn't named as <package>/<skill>/<path>, or leads out of the package's skills/ with `..` */
    private locate(file: string): string | undefined {
        const [ , packageName, skill, path ] = SKILL_FILE.exec(file) ?? [];
        return path === undefined || file.split('/').includes('..') ? undefined : join(this.project, 'node_modules', packageName, 'skills', skill, path);
    }
}

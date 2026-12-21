// What a results directory's runs evaluated, as its conditions.json has it: the packages, as the commit of the monorepo
// they were packed from and the lockfile that installed them have them, the skills they ship, the specs, the template, the
// local API server and the agents. Two results directories compare only where their conditions say what differs.
import { createHash } from 'node:crypto';
import { join, relative, sep } from 'node:path';

import type { Agent } from './agents/index.ts';
import type { Filesystem } from './filesystem.ts';
import { Conditions, type VerdictThresholds } from './results/schemas.ts';
import { validated } from './schemas/problems.ts';
import type { Specs } from './specs.ts';

export interface RunConditionsDependencies {
    /** The commit a directory is at, as git's commitOf has it, or undefined when it's in no repository */
    commitOf: (directory: string, revision?: string) => string | undefined;
    /** A SHA-256 of a file, or of a directory's files, as tree.ts' hashOf has it */
    hashOf: (path: string) => string;
    filesystem: Pick<Filesystem, 'readFile'>;
}

/** What the runs of one results directory evaluated */
export interface Evaluated {
    /** The monorepo the packages were packed from, which only the skills' paths in it are named relative to */
    root: string;
    /** The commit the monorepo was at as they were packed */
    commit: string;
    specs: Specs;
    /** The specs' cases the runs ran */
    cases: readonly string[];
    template: { repository: string, commit: string };
    /** The lockfile saved for the template's projects, by the template's name */
    lockfile: { template: string, path: string };
    /** The skills/ directories the packages ship, in the monorepo, whether or not this condition's project installed them */
    skillDirectories: readonly string[];
    /** Whether the packages shipped their skills, or had them deleted from the project's node_modules, for the condition without skills */
    skillsShipped: boolean;
    port: number;
    agents: Partial<Record<Agent, { model: string, version: string }>>;
    /** The thresholds the comparison's verdict is decided by */
    thresholds: VerdictThresholds;
}

export class RunConditions {

    private readonly dependencies: RunConditionsDependencies;

    constructor(dependencies: RunConditionsDependencies) {
        this.dependencies = dependencies;
    }

    /** Why the packages of `root`, the monorepo, can't be named in conditions.json: it's at no commit, which names them */
    commitProblems(root: string): string[] {
        return this.dependencies.commitOf(root) === undefined ? [ `the monorepo, ${ root }, isn't at a commit: conditions.json names the commit the packages were packed from` ] : [];
    }

    /** conditions.json, for runs that evaluated `evaluated`; it throws for a lockfile that isn't there */
    of(evaluated: Evaluated): Conditions {
        const { commitOf, hashOf } = this.dependencies;
        const rules = hashOf(join(evaluated.specs.directory, 'rules'));
        const requests = evaluated.specs.requestHashes(hashOf);
        // as the harness reads it back, so that it never writes conditions it would refuse to compare
        return validated(Conditions, {
            packages: { commit: evaluated.commit, tarballs: this.tarballsOf(evaluated.lockfile.path) },
            skills: { shipped: evaluated.skillsShipped, hash: this.skillsHashOf(evaluated.root, evaluated.skillDirectories) },
            specs: {
                commit: commitOf(evaluated.specs.directory) ?? null,
                cases: Object.fromEntries([ ...new Set(evaluated.cases) ].sort().map(name => [ name, { request: requests[name], rules } ])),
            },
            templates: { [evaluated.template.repository]: evaluated.template.commit },
            lockfiles: { [evaluated.lockfile.template]: hashOf(evaluated.lockfile.path) },
            apiServer: { port: evaluated.port },
            agents: evaluated.agents,
            verdict: evaluated.thresholds,
        }, 'conditions.json');
    }

    /** Each @serenity-js package's npm integrity hash, as the saved lockfile installed it from its tarball */
    private tarballsOf(lockfile: string): Record<string, string> {
        const text = this.dependencies.filesystem.readFile(lockfile);
        if (text === undefined) {
            throw new Error(`${ lockfile } isn't there: the project's preparation saves it`);
        }
        let packages: Record<string, { resolved?: unknown, integrity?: unknown }>;
        try {
            packages = (JSON.parse(text) as { packages?: typeof packages } | null)?.packages ?? {};
        }
        catch (error) {
            throw new Error(`${ lockfile } isn't JSON: ${ (error as Error).message }`, { cause: error });
        }
        return Object.fromEntries(Object.entries(packages)
            .filter(([ path, entry ]) => path.startsWith('node_modules/@serenity-js/') && typeof entry.resolved === 'string' && entry.resolved.startsWith('file:') && typeof entry.integrity === 'string')
            .map(([ path, entry ]) => [ path.slice('node_modules/'.length), entry.integrity as string ]));
    }

    /** A SHA-256 of the skills the packages ship: each skills/ directory's path in the monorepo, and its hash, in order */
    private skillsHashOf(root: string, skillDirectories: readonly string[]): string {
        const lines = skillDirectories.map(directory => `${ relative(root, directory).split(sep).join('/') } ${ this.dependencies.hashOf(directory) }`).sort();
        return `sha256:${ createHash('sha256').update(`${ lines.join('\n') }\n`).digest('hex') }`;
    }
}

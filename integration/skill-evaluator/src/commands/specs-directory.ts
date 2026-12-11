// What the commands do with the specs directory they're given: read it, refuse it with every problem when it isn't
// valid, find the one template its projects start from, and say so on the console.
import { run } from '../child-processes.ts';
import { gitDirectoryDiff } from '../rules.ts';
import { Specs } from '../specs.ts';

export const log = (message: string): void => console.log(`skill-evaluator: ${ message }`);

/** The specs directory, read; it throws with every problem, each with its file, when there's any. */
export function validSpecs(directory: string): Specs {
    const specs = Specs.read(directory, gitDirectoryDiff(run));
    const problems = specs.validate();
    if (problems.length > 0) {
        throw new Error(specsProblems(directory, problems));
    }
    return specs;
}

/**
 * The template every project of `specs` starts from, at its commit, which `--template` is a clone of. It refuses specs
 * whose projects start from more than one, saying what `command` does with one, such as "run runs the cases in one".
 */
export function templateOf(specs: Specs, command: string): { repository: string, commit: string } {
    const templates = new Map<string, string[]>();
    for (const project of specs.projects.values()) {
        const { repository, commit } = project.definition.template;
        templates.set(`${ repository } at ${ commit }`, [ ...templates.get(`${ repository } at ${ commit }`) ?? [], project.name ]);
    }
    if (templates.size !== 1) {
        throw new Error(`the projects start from ${ templates.size } templates, and ${ command }: ${ [ ...templates ].map(([ template, projects ]) => `${ template } (${ projects.join(', ') })`).join(', ') }`);
    }
    return [ ...specs.projects.values() ][0].definition.template;
}

export const counted = (count: number, thing: string) => `${ count } ${ thing }${ count === 1 ? '' : 's' }`;

/** Every problem of a specs directory, each with its file, as validate lists them */
function specsProblems(directory: string, problems: readonly string[]): string {
    return [ `${ directory } has ${ counted(problems.length, 'problem') }:`, ...problems.map(problem => `  ${ problem }`) ].join('\n');
}

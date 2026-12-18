// validate <specs>: checks a specs directory, and lists everything that's wrong with it, without a template, the
// compiled packages or the network.
import { resolve } from 'node:path';

import type { CommandModule } from 'yargs';

import { counted, log, validSpecs } from './specs-directory.ts';
import { notEmpty } from './usage.ts';

export interface ValidateArguments {
    /** The specs directory, with its cases/, rules/ and projects/ */
    specs: string;
}

/** The validate command, which resolves the specs directory against `cwd`, and gives it to `handler` */
export function validateCommand(cwd: string, handler: (args: ValidateArguments) => Promise<void>): CommandModule<object, { specs: string }> {
    return {
        command: 'validate <specs>',
        describe: "Checks a specs directory, and lists everything that's wrong with it",
        builder: yargs => yargs
            .positional('specs', { type: 'string', demandOption: true, describe: 'The specs directory, with its cases/, rules/ and projects/' })
            .check(notEmpty('specs')),
        handler: argv => handler({ specs: resolve(cwd, argv.specs) }),
    };
}

/**
 * Checks a specs directory: its layout, its files' fields, what its cases name, its reference solutions' markers, and
 * every pattern rule against its examples. A rule without a rule.yml is documented, and not scored. Throws with every
 * problem, each with its file, when there's any.
 */
export function validateSpecs(directory: string, logged: (message: string) => void = log): void {
    const specs = validSpecs(directory);
    const examples = [ ...specs.rules.values() ].filter(rule => rule.patterns).reduce((sum, rule) => sum + rule.examples.length, 0);
    // a rule without a rule.yml is documented, and nothing scores it: it has no patterns to check
    const notScored = [ ...specs.rules.values() ].filter(rule => ! rule.patterns).map(rule => rule.name);
    const notScoredNote = notScored.length === 0
        ? ''
        : `; ${ counted(notScored.length, 'rule') } without a rule.yml ${ notScored.length === 1 ? "isn't" : "aren't" } scored: ${ notScored.join(', ') }`;
    logged(`${ directory } is valid: ${ counted(specs.cases.size, 'case') }, ${ counted(specs.projects.size, 'project') } and ${ counted(specs.rules.size, 'rule') }, with the patterns' ${ counted(examples, 'example') } checked${ notScoredNote }`);
}

// What the commands share about their command line: what a mistake in it is, and the checks of their arguments.

/** A mistake in the command line, as yargs reports it, rather than a command that failed */
export class UsageError extends Error {
    override readonly name = 'UsageError';
}

/** A check of a command's arguments, for yargs' `.check()`: that none of `names` is an empty string, which `resolve` would take for the working directory */
export function notEmpty(...names: string[]): (parsed: Record<string, unknown>) => true {
    return parsed => {
        const empty = names.find(name => parsed[name] === '');
        if (empty !== undefined) {
            throw new Error(`${ empty } is empty: give it a directory`);
        }
        return true;
    };
}

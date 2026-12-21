// An evaluation's results: a results directory for each condition it ran, with the skills the packages ship and
// without them, the local API server's log of every run, and the comparison of the two conditions. The only code that
// knows their layout.
import { join } from 'node:path';

import { writeJsonTo } from '../filesystem.ts';
import type { ProjectName } from '../work.ts';
import type { Comparison } from './comparison.ts';
import { ResultsDirectory, type ResultsFilesystem } from './results-directory.ts';

export class EvaluationDirectory {

    readonly directory: string;
    private readonly filesystem: ResultsFilesystem;

    constructor(directory: string, filesystem: ResultsFilesystem) {
        this.directory = directory;
        this.filesystem = filesystem;
    }

    /** The results of the runs of `condition`, in `<evaluation>/<condition>/` */
    condition(condition: ProjectName): ResultsDirectory {
        return new ResultsDirectory(join(this.directory, condition), this.filesystem);
    }

    /** The local API server's log, of every run, in either condition */
    get serverLog(): string {
        return join(this.directory, 'server.jsonl');
    }

    /** comparison.md, which comparison.json is saved next to */
    get comparisonFile(): string {
        return join(this.directory, 'comparison.md');
    }

    /** comparison.json and comparison.md */
    saveComparison(comparison: Comparison): void {
        writeJsonTo(this.filesystem, join(this.directory, 'comparison.json'), comparison);
        this.filesystem.writeFile(this.comparisonFile, comparison.toMarkdown());
    }
}

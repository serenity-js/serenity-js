// Whether a run read the skill files its case needs.
import type { SkillRead } from './streams.ts';

export interface LoadingScore {
    /** The skill files the case needs */
    needed: string[];
    /** The skill files the run read, once each */
    read: string[];
    missing: string[];
    /** Every needed file read, as for a case that needs none, whatever it read */
    right: boolean;
}

/** How a run loaded skills, against the files its case needs. */
export function scoreReads(neededFiles: readonly string[], reads: SkillRead[]): LoadingScore {
    const needed = [ ...new Set(neededFiles) ].sort();
    const read = [ ...new Set(reads.map(skillRead => skillRead.file)) ].sort();
    const missing = needed.filter(file => ! read.includes(file));

    return {
        needed,
        read,
        missing,
        right: missing.length === 0,
    };
}

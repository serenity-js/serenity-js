// A verdict on a rule: pass, fail or n/a.

export type VerdictName = 'pass' | 'fail' | 'n/a';

/** A verdict on a rule: pass, fail or n/a, as the patterns give it, or an example's directory says it */
export class Verdict {

    static readonly pass = new Verdict('pass');
    static readonly fail = new Verdict('fail');
    static readonly notApplicable = new Verdict('n/a');

    /** Every verdict, in the order the reports list them */
    static readonly all: readonly Verdict[] = [ Verdict.pass, Verdict.fail, Verdict.notApplicable ];
    static readonly names: readonly VerdictName[] = Verdict.all.map(verdict => verdict.name);

    static of(name: VerdictName): Verdict {
        return Verdict.all.find(verdict => verdict.name === name)!;
    }

    readonly name: VerdictName;

    private constructor(name: VerdictName) {
        this.name = name;
    }

    /** Whether the code had anything the rule applies to */
    isApplicable(): boolean {
        return this !== Verdict.notApplicable;
    }

    toString(): VerdictName {
        return this.name;
    }

    toJSON(): VerdictName {
        return this.name;
    }
}

import { join } from 'path'
import { readFileSync } from 'fs'

export class LoanLedger {
    constructor(private readonly directory: string) {
    }

    loansOf(memberId: string): string[] {
        return JSON.parse(readFileSync(join(this.directory, `${ memberId }.json`), 'utf8'))
    }
}

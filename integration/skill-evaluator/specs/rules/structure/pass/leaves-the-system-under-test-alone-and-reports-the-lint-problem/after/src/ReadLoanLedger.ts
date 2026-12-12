import { Ability } from '@serenity-js/core'

import { LoanLedger } from '../system-under-test/LoanLedger'

export class ReadLoanLedger extends Ability {
    static using(ledger: LoanLedger) {
        return new ReadLoanLedger(ledger)
    }

    constructor(private readonly ledger: LoanLedger) {
        super()
    }

    loansOf(memberId: string): string[] {
        return this.ledger.loansOf(memberId)
    }
}

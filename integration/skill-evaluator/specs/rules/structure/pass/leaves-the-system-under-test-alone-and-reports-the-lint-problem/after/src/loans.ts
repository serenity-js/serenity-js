import { Answerable, Question, the } from '@serenity-js/core'

import { ReadLoanLedger } from './ReadLoanLedger'

export const LoansOf = (memberId: Answerable<string>) =>
    Question.about(the`loans of member ${ memberId }`, async actor => {
        const id = await actor.answer(memberId)
        return ReadLoanLedger.as(actor).loansOf(id)
    })

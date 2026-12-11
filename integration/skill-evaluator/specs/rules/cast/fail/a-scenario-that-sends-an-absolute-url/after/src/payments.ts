import { Ensure, equals } from '@serenity-js/assertions'
import { Answerable, Question, QuestionAdapter, Task, the } from '@serenity-js/core'
import { GetRequest, LastResponse, Send } from '@serenity-js/rest'

interface PaymentResponse {
    orderReference: string
    status: string
}

export class Payments {
    static lookUp = (orderReference: Answerable<string>) =>
        Task.where(the`#actor looks up the payment for order ${ orderReference }`,
            Send.a(GetRequest.to(Question.about('the payment URL', async actor => {
                const reference = await actor.answer(orderReference)
                return `https://payments.example.com/payments/${ reference }`
            }))),
            Ensure.that(LastResponse.status(), equals(200)),
        )

    static status = (): QuestionAdapter<string> =>
        LastResponse.body<PaymentResponse>().status.describedAs('the payment status')
}

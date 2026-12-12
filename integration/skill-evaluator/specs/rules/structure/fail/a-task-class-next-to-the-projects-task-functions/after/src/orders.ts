import { Ensure, equals } from '@serenity-js/assertions'
import { Actor, Answerable, q, Question, Task, the } from '@serenity-js/core'
import { DeleteRequest, LastResponse, PutRequest, Send } from '@serenity-js/rest'

interface Order {
    reference: string;
    productId: string;
    status: string;
}

export const PlaceOrder = (reference: Answerable<string>, productId: Answerable<string>) =>
    Task.where(the`#actor places order ${ reference } for ${ productId }`,
        Send.a(PutRequest.to(q`/orders/${ reference }`).with(Question.fromObject({ productId }))),
        Ensure.that(LastResponse.status(), equals(201)),
    )

export class CancelOrder extends Task {
    static called = (reference: Answerable<string>) =>
        new CancelOrder(reference)

    protected constructor(private readonly reference: Answerable<string>) {
        super(the`#actor cancels order ${ reference }`)
    }

    async performAs(actor: Actor): Promise<void> {
        await actor.attemptsTo(
            Send.a(DeleteRequest.to(q`/orders/${ this.reference }`)),
            Ensure.that(LastResponse.status(), equals(200)),
        )
    }
}

export const OrderStatus = () =>
    LastResponse.body<Order>().status
        .describedAs('order status')

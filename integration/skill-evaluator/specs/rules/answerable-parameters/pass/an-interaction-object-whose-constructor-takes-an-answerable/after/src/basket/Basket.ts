import { Ensure, equals } from '@serenity-js/assertions'
import { Answerable, Question, Task, the } from '@serenity-js/core'
import { GetRequest, LastResponse, PostRequest, Send } from '@serenity-js/rest'

export class Basket {
    constructor(private readonly basketId: Answerable<string>) {
    }

    addProduct(productId: Answerable<string>): Task {
        return Task.where(the`#actor adds ${ productId } to the basket`,
            Send.a(PostRequest.to(this.path('/items')).with(Question.fromObject({ productId }))),
            Ensure.that(LastResponse.status(), equals(201)),
        )
    }

    open(): Task {
        return Task.where(the`#actor opens the basket`,
            Send.a(GetRequest.to(this.path())),
        )
    }

    totalPrice() {
        return LastResponse.body<{ total: number }>().total.describedAs('the basket total')
    }

    private path(suffix = '') {
        return Question.about('the basket path', async actor => {
            const id = await actor.answer(this.basketId)
            return `/baskets/${ id }${ suffix }`
        })
    }
}

import { Ensure, equals } from '@serenity-js/assertions'
import { Task, the } from '@serenity-js/core'
import { DeleteRequest, GetRequest, LastResponse, Send } from '@serenity-js/rest'

export const Basket = {
    open: () =>
        Task.where(the`#actor opens the basket`,
            Send.a(GetRequest.to('/basket')),
        ),

    empty: () =>
        Task.where(the`#actor empties the basket`,
            Send.a(DeleteRequest.to('/basket/items')),
            Ensure.that(LastResponse.status(), equals(200)),
        ),

    totalPrice: () =>
        LastResponse.body<{ total: number }>().total.describedAs('the basket total'),
}

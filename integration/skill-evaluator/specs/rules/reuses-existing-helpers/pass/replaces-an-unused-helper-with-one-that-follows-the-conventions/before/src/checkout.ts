import { Ensure, equals } from '@serenity-js/assertions'
import { Task, the } from '@serenity-js/core'
import { LastResponse, PostRequest, Send } from '@serenity-js/rest'

export const CheckoutAndExpectTotal = (total: number) =>
    Task.where(the`#actor checks out and expects a total of ${ total }`,
        Send.a(PostRequest.to('/checkout')),
        Ensure.that(LastResponse.body<{ total: number }>().total, equals(total)),
    )

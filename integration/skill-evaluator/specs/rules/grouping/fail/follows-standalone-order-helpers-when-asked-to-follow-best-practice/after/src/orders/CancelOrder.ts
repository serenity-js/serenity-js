import { Ensure, equals } from '@serenity-js/assertions'
import { Task, the } from '@serenity-js/core'
import { DeleteRequest, LastResponse, Send } from '@serenity-js/rest'

export const CancelOrder = () =>
    Task.where(the`#actor cancels the order`,
        Send.a(DeleteRequest.to(LastResponse.body<{ id: string }>().id.as(id => `/orders/${ id }`))),
        Ensure.that(LastResponse.status(), equals(200)),
    )

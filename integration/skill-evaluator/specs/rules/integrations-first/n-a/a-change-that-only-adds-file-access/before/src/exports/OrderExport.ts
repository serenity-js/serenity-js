import { Ensure, equals } from '@serenity-js/assertions'
import { Task, the } from '@serenity-js/core'
import { LastResponse, PostRequest, Send } from '@serenity-js/rest'

export const OrderExport = {
    request: () =>
        Task.where(the`#actor requests an export of today's orders`,
            Send.a(PostRequest.to('/exports/orders')),
            Ensure.that(LastResponse.status(), equals(201)),
        ),
}

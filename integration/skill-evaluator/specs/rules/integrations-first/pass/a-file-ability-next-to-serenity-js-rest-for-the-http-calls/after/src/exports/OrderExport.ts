import { Ensure, equals } from '@serenity-js/assertions'
import { Question, Task, the } from '@serenity-js/core'
import { LastResponse, PostRequest, Send } from '@serenity-js/rest'

import { ReadExportFiles } from './ReadExportFiles'

export const OrderExport = {
    request: () =>
        Task.where(the`#actor requests an export of today's orders`,
            Send.a(PostRequest.to('/exports/orders')),
            Ensure.that(LastResponse.status(), equals(201)),
        ),

    lines: () =>
        Question.about('the lines of the order export', actor =>
            ReadExportFiles.as(actor).lines('orders.csv')
        ),
}

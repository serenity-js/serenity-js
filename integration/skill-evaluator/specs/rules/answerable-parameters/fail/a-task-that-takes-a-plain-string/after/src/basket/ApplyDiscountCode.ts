import { Ensure, equals } from '@serenity-js/assertions'
import { Task, the } from '@serenity-js/core'
import { LastResponse, PostRequest, Send } from '@serenity-js/rest'

export const ApplyDiscountCode = (code: string) =>
    Task.where(the`#actor applies discount code ${ code }`,
        Send.a(PostRequest.to('/basket/discounts').with({ code })),
        Ensure.that(LastResponse.status(), equals(201)),
    )

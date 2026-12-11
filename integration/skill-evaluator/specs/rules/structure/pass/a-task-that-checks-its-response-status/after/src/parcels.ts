import { Ensure, equals } from '@serenity-js/assertions'
import { Answerable, q, Question, Task, the } from '@serenity-js/core'
import { LastResponse, PostRequest, Send } from '@serenity-js/rest'

export class Parcel {
    static status = () =>
        LastResponse.body<{ status: string }>().status
            .describedAs('parcel status')

    static register = (trackingNumber: Answerable<string>) =>
        Task.where(the`#actor registers parcel ${ trackingNumber }`,
            Send.a(PostRequest.to(q`/parcels/${ trackingNumber }`)),
        )

    static redirect = (trackingNumber: Answerable<string>, postcode: Answerable<string>) =>
        Task.where(the`#actor redirects parcel ${ trackingNumber } to ${ postcode }`,
            Send.a(PostRequest.to(q`/parcels/${ trackingNumber }/redirection`).with(Question.fromObject({ postcode }))),
            Ensure.that(LastResponse.status(), equals(200)),
        )
}

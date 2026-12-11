import { Ensure, equals } from '@serenity-js/assertions'
import { Answerable, q, Task, the } from '@serenity-js/core'
import { LastResponse, PostRequest, Send } from '@serenity-js/rest'

export const PostParcelRecord = (trackingNumber: Answerable<string>) =>
    Task.where(the`#actor posts a parcel record for ${ trackingNumber }`,
        Send.a(PostRequest.to(q`/parcels/${ trackingNumber }`)),
        Ensure.that(LastResponse.status(), equals(201)),
    )

export const ParcelStatus = () =>
    LastResponse.body<{ status: string }>().status
        .describedAs('parcel status')

export const RegisterParcel = (trackingNumber: Answerable<string>) =>
    Task.where(the`#actor registers parcel ${ trackingNumber }`,
        PostParcelRecord(trackingNumber),
    )

export const HoldParcelAtDepot = (trackingNumber: Answerable<string>) =>
    Task.where(the`#actor asks the depot to hold parcel ${ trackingNumber }`,
        Send.a(PostRequest.to(q`/parcels/${ trackingNumber }/hold`)),
        Ensure.that(LastResponse.status(), equals(200)),
    )

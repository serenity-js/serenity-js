import { Answerable, q, Task, the } from '@serenity-js/core'
import { LastResponse, PostRequest, Send } from '@serenity-js/rest'

export const ParcelStatus = () =>
    LastResponse.body<{ status: string }>().status
        .describedAs('parcel status')

export const RegisterParcel = (trackingNumber: Answerable<string>) =>
    Task.where(the`#actor registers parcel ${ trackingNumber }`,
        Send.a(PostRequest.to(q`/parcels/${ trackingNumber }`)),
    )

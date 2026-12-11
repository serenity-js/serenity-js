import { equals } from '@serenity-js/assertions'
import { Answerable, Task, the, Wait } from '@serenity-js/core'

import { DeliveryStatus } from './DeliveryStatus'
import { UploadProofOfDelivery } from './UploadProofOfDelivery'

export const DeliverParcel = (parcelId: Answerable<string>, photo: Answerable<string>) =>
    Task.where(the`#actor delivers parcel ${ parcelId }`,
        UploadProofOfDelivery(parcelId, photo),
        Wait.until(DeliveryStatus(parcelId), equals('delivered')),
    )

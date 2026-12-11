import { Answerable, Interaction, the } from '@serenity-js/core'

import { StoreDocuments } from './StoreDocuments'

export const UploadProofOfDelivery = (parcelId: Answerable<string>, photo: Answerable<string>) =>
    Interaction.where(the`#actor uploads proof of delivery for parcel ${ parcelId }`, async actor => {
        const id = await actor.answer(parcelId)
        const contents = await actor.answer(photo)
        const store = StoreDocuments.as(actor)

        const uploadId = await store.startUpload(`proof-of-delivery/${ id }.jpg`)
        await store.sendContents(uploadId, contents)
    })

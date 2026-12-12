import { Answerable, Question } from '@serenity-js/core'

import { TrackParcels } from './TrackParcels'

export const Parcel = {
    status: (parcelId: Answerable<string>) =>
        Question.about('the parcel status', async actor => {
            const id = await actor.answer(parcelId)
            return TrackParcels.as(actor).statusOf(id)
        }),

    isDelivered: (parcelId: Answerable<string>) =>
        Question.about('whether the parcel is delivered', async actor => {
            const id = await actor.answer(parcelId)
            const status = await TrackParcels.as(actor).statusOf(id)
            return status === 'delivered'
        }),
}

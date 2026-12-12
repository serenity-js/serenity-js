import { Answerable, Question } from '@serenity-js/core'

import { TrackParcels } from './TrackParcels'

export const DeliveryStatus = (parcelId: Answerable<string>) =>
    Question.about('the delivery status', async actor => {
        const id = await actor.answer(parcelId)
        return TrackParcels.as(actor).statusOf(id)
    })

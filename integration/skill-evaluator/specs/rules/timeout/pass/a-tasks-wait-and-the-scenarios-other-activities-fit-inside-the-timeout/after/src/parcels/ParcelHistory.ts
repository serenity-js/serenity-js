import { Answerable, Question, the } from '@serenity-js/core';
import { CallAnApi } from '@serenity-js/rest';

export const ParcelHistory = (trackingNumber: Answerable<string>) =>
    Question.about(the`the tracking history of parcel ${ trackingNumber }`, async actor => {
        const parcel = await actor.answer(trackingNumber);
        const response = await CallAnApi.as(actor).request({ method: 'GET', url: `/parcels/${ parcel }/history` });
        return response.data as string[];
    });

import { Question } from '@serenity-js/core';
import { CallAnApi } from '@serenity-js/rest';

interface Parcel {
    trackingNumber: string;
    location: string;
}

export const ParcelLocation = (trackingNumber: string) =>
    Question.about(`the location of parcel ${ trackingNumber }`, async actor => {
        const response = await CallAnApi.as(actor).request({ method: 'GET', url: `/parcels/${ trackingNumber }` });
        const parcel: Parcel = response.data;

        console.debug('Parcel tracker responded with', parcel);

        return parcel.location;
    });

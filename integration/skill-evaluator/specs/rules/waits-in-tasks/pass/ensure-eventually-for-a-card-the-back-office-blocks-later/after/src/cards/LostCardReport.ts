import { Answerable, Question, the } from '@serenity-js/core';
import { CallAnApi } from '@serenity-js/rest';

export const LostCardReport = (cardNumber: Answerable<string>) =>
    Question.about(the`the status of the lost card report for ${ cardNumber }`, async actor => {
        const card = await actor.answer(cardNumber);
        const response = await CallAnApi.as(actor).request({ method: 'GET', url: `/cards/${ card }/lost-card-report` });
        return response.data.status as string;
    });

import { Answerable, Question, the } from '@serenity-js/core';
import { CallAnApi } from '@serenity-js/rest';

export const CardStatus = (cardNumber: Answerable<string>) =>
    Question.about(the`the status of card ${ cardNumber }`, async actor => {
        const card = await actor.answer(cardNumber);
        const response = await CallAnApi.as(actor).request({ method: 'GET', url: `/cards/${ card }` });
        return response.data.status as string;
    });

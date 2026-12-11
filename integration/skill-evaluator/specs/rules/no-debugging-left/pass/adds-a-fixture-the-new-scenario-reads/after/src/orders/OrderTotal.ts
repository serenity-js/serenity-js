import { Answerable, Question, the } from '@serenity-js/core';
import { CallAnApi } from '@serenity-js/rest';

export const OrderTotal = (orderId: Answerable<string>) =>
    Question.about(the`the total of order ${ orderId }`, async actor => {
        const id = await actor.answer(orderId);
        const response = await CallAnApi.as(actor).request({ method: 'GET', url: `/orders/${ id }` });
        return response.data.total as number;
    });

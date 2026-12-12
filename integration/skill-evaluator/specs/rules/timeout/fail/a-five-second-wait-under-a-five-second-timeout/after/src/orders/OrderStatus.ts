import { Question } from '@serenity-js/core';
import { CallAnApi } from '@serenity-js/rest';

export const OrderStatus = (orderId: string) =>
    Question.about(`the status of order ${ orderId }`, async actor => {
        const response = await CallAnApi.as(actor).request({ method: 'GET', url: `/orders/${ orderId }` });
        return response.data.status as string;
    });

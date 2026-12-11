import { Question } from '@serenity-js/core';
import { CallAnApi } from '@serenity-js/rest';

export interface ReceiptDetails {
    number: string;
    total: number;
}

export const Receipt = () =>
    Question.about<ReceiptDetails | undefined>('the receipt for the last payment', async actor => {
        const response = await CallAnApi.as(actor).request({ method: 'GET', url: '/payments/last/receipt', validateStatus: () => true });
        return response.status === 200 ? response.data : undefined;
    });

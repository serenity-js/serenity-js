import { Answerable, Interaction, the } from '@serenity-js/core';
import { CallAnApi } from '@serenity-js/rest';

export const PayWithCard = (cardNumber: Answerable<string>) =>
    Interaction.where(the`#actor pays with card ${ cardNumber }`, async actor => {
        const card = await actor.answer(cardNumber);

        try {
            await CallAnApi.as(actor).request({ method: 'POST', url: '/payments', data: { card } });
        }
        catch (error) {
            console.error('Payment failed', error);
            throw error;
        }
    });

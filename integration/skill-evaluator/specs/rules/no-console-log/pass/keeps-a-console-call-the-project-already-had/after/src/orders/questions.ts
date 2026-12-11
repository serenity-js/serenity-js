import { Question, type UsesAbilities } from '@serenity-js/core';
import { type Answerable, the } from '@serenity-js/core';
import { CallAnApi } from '@serenity-js/rest';

interface Order {
    id: string;
    status: string;
    deliveryDate: string;
}

const order = async (actor: UsesAbilities, orderId: string): Promise<Order> => {
    const response = await CallAnApi.as(actor).request({ method: 'GET', url: `/orders/${ orderId }` });
    if (response.status !== 200) {
        console.warn(`The shop responded with ${ response.status } for order ${ orderId }`);
    }
    return response.data;
};

export const OrderStatus = (orderId: string) =>
    Question.about(`the status of order ${ orderId }`, async actor =>
        (await order(actor, orderId)).status,
    );

export const DeliveryDate = (orderId: Answerable<string>) =>
    Question.about(the`the delivery date of order ${ orderId }`, async actor =>
        (await order(actor, await actor.answer(orderId))).deliveryDate,
    );

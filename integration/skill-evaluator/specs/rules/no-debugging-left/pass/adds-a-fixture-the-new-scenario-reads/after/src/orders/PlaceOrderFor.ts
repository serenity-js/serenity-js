import { Ensure, equals } from '@serenity-js/assertions';
import { Answerable, Question, Task, the } from '@serenity-js/core';
import { LastResponse, PostRequest, Send } from '@serenity-js/rest';

export interface Basket {
    items: Array<{ sku: string, quantity: number, price: number }>;
}

const OrderFor = (orderId: Answerable<string>, basket: Answerable<Basket>) =>
    Question.about('the order', async actor => {
        const id = await actor.answer(orderId);
        const { items } = await actor.answer(basket);

        return { id, items };
    });

export const PlaceOrderFor = (orderId: Answerable<string>, basket: Answerable<Basket>) =>
    Task.where(the`#actor places order ${ orderId } for a basket`,
        Send.a(PostRequest.to('/orders').with(OrderFor(orderId, basket))),
        Ensure.that(LastResponse.status(), equals(201)),
    );

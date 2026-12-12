import { Ensure, equals } from '@serenity-js/assertions';
import { Answerable, Question, Task, the, Wait } from '@serenity-js/core';
import { LastResponse, PostRequest, Send } from '@serenity-js/rest';

import { OrderStatus } from './OrderStatus';

export const PlaceOrder = (orderId: Answerable<string>) =>
    Task.where(the`#actor places order ${ orderId }`,
        Send.a(PostRequest.to('/orders').with(Question.fromObject({ id: orderId, items: [ { sku: 'tea-pot', quantity: 1 } ] }))),
        Ensure.that(LastResponse.status(), equals(202)),
        Wait.until(OrderStatus(orderId), equals('confirmed')),
    );

import { Ensure, equals } from '@serenity-js/assertions';
import { Task, the } from '@serenity-js/core';
import { LastResponse, PostRequest, Send } from '@serenity-js/rest';

export const PlaceOrder = (orderId: string) =>
    Task.where(the`#actor places order ${ orderId }`,
        Send.a(PostRequest.to('/orders').with({ id: orderId, items: [ { sku: 'tea-pot', quantity: 1 } ] })),
        Ensure.that(LastResponse.status(), equals(202)),
    );

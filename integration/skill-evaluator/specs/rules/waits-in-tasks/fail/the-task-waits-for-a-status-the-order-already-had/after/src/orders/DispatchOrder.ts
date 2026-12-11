import { Ensure, equals, isPresent } from '@serenity-js/assertions';
import { Task, the, Wait } from '@serenity-js/core';
import { LastResponse, PostRequest, Send } from '@serenity-js/rest';

import { OrderStatus } from './OrderStatus';

export const DispatchOrder = (orderId: string) =>
    Task.where(the`#actor dispatches order ${ orderId }`,
        Send.a(PostRequest.to('/warehouse/dispatches').with({ orderId })),
        Ensure.that(LastResponse.status(), equals(202)),
        Wait.until(OrderStatus(orderId), isPresent()),
    );

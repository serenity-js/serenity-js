import { Ensure, equals } from '@serenity-js/assertions';
import { Duration, Task, the, Wait } from '@serenity-js/core';
import { LastResponse, PostRequest, Send } from '@serenity-js/rest';

import { OrderStatus } from './OrderStatus';

export const DispatchOrder = (orderId: string) =>
    Task.where(the`#actor dispatches order ${ orderId }`,
        Send.a(PostRequest.to('/warehouse/dispatches').with({ orderId })),
        Ensure.that(LastResponse.status(), equals(202)),
        Wait.upTo(Duration.ofSeconds(5)).until(OrderStatus(orderId), equals('shipped')),
    );

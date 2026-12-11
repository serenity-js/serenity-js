import { Ensure, equals } from '@serenity-js/assertions';
import { Answerable, Question, Task, the, Wait } from '@serenity-js/core';
import { LastResponse, PostRequest, Send } from '@serenity-js/rest';

import { OrderStatus } from './OrderStatus';

export const DispatchOrder = (orderId: Answerable<string>) =>
    Task.where(the`#actor dispatches order ${ orderId }`,
        Send.a(PostRequest.to('/warehouse/dispatches').with(Question.fromObject({ orderId }))),
        Ensure.that(LastResponse.status(), equals(202)),
        Wait.until(OrderStatus(orderId), equals('shipped')),
    );

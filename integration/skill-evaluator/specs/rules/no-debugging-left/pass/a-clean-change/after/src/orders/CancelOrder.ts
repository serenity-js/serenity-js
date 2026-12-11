import { Ensure, equals } from '@serenity-js/assertions';
import { Answerable, q, Task, the } from '@serenity-js/core';
import { LastResponse, PostRequest, Send } from '@serenity-js/rest';

export const CancelOrder = (orderId: Answerable<string>) =>
    Task.where(the`#actor cancels order ${ orderId }`,
        Send.a(PostRequest.to(q`/orders/${ orderId }/cancellation`)),
        Ensure.that(LastResponse.status(), equals(202)),
    );

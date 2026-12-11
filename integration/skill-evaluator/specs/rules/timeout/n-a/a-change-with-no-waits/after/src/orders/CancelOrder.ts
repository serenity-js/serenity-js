import { Ensure, equals } from '@serenity-js/assertions';
import { Task, the } from '@serenity-js/core';
import { LastResponse, PostRequest, Send } from '@serenity-js/rest';

export const CancelOrder = (orderId: string) =>
    Task.where(the`#actor cancels order ${ orderId }`,
        Send.a(PostRequest.to(`/orders/${ orderId }/cancellation`)),
        Ensure.that(LastResponse.status(), equals(200)),
    );

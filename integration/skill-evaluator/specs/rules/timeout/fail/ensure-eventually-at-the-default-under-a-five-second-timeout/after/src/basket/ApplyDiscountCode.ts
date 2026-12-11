import { Ensure, equals } from '@serenity-js/assertions';
import { Answerable, Task, the } from '@serenity-js/core';
import { LastResponse, PostRequest, Send } from '@serenity-js/rest';

import { BasketTotal } from './BasketTotal';

export const ApplyDiscountCode = (code: string, expectedTotal: Answerable<number>) =>
    Task.where(the`#actor applies discount code ${ code }`,
        Send.a(PostRequest.to('/basket/discount-codes').with({ code })),
        Ensure.that(LastResponse.status(), equals(202)),
        Ensure.eventually(BasketTotal(), equals(expectedTotal)),
    );

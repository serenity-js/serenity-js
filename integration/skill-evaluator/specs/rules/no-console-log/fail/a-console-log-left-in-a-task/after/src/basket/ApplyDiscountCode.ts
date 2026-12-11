import { Ensure, equals } from '@serenity-js/assertions';
import { Task, the } from '@serenity-js/core';
import { LastResponse, PostRequest, Send } from '@serenity-js/rest';

export const ApplyDiscountCode = (code: string) => {
    console.log(`Applying discount code ${ code }`);

    return Task.where(the`#actor applies discount code ${ code }`,
        Send.a(PostRequest.to('/basket/discount-codes').with({ code })),
        Ensure.that(LastResponse.status(), equals(201)),
    );
};

import { Ensure, equals, isPresent } from '@serenity-js/assertions';
import { Answerable, Question, Task, the, Wait } from '@serenity-js/core';
import { LastResponse, PostRequest, Send } from '@serenity-js/rest';

import { Receipt } from './Receipt';

export const PayForBasket = (cardNumber: Answerable<string>) =>
    Task.where(the`#actor pays for the basket with card ${ cardNumber }`,
        Send.a(PostRequest.to('/payments').with(Question.fromObject({ card: cardNumber }))),
        Ensure.that(LastResponse.status(), equals(202)),
        Wait.until(Receipt(), isPresent()),
    );

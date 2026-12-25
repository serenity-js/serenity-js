import { Ensure, equals } from '@serenity-js/assertions';
import { Answerable, Task, the } from '@serenity-js/core';
import { LastResponse, PostRequest, Send } from '@serenity-js/rest';

const RequestToCalculateExpressions = (expressions: Answerable<string[]>) =>
    PostRequest.to('/v4')
        .with({ expr: expressions })
        .describedAs(the`a request to calculate ${ expressions }`);

/** Calculates expressions with the math.js API, and answers questions about the results of the last calculation. */
export const Calculator = {
    calculateAll: (expressions: Answerable<string[]>) =>
        Task.where(the`#actor calculates ${ expressions }`,
            Send.a(RequestToCalculateExpressions(expressions)),
            Ensure.that(LastResponse.status(), equals(200)),
        ),

    // the POST endpoint answers with the results as text
    lastResults: () =>
        LastResponse.body<{ result: string[] }>().result.describedAs('the results of the last calculation'),
};

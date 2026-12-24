import { Ensure, equals } from '@serenity-js/assertions';
import { Answerable, Task, the } from '@serenity-js/core';
import { GetRequest, LastResponse, Send } from '@serenity-js/rest';

const RequestToCalculateExpression = (expression: Answerable<string>) =>
    GetRequest.to('/v4').using({ params: { expr: expression } })
        .describedAs(the`a request to calculate ${ expression }`);

/** Calculates an expression with the math.js API, and answers questions about the result of the last calculation. */
export const Calculator = {
    calculate: (expression: Answerable<string>) =>
        Task.where(the`#actor calculates ${ expression }`,
            Send.a(RequestToCalculateExpression(expression)),
            Ensure.that(LastResponse.status(), equals(200)),
        ),

    lastResult: <T>() =>
        LastResponse.body<T>().describedAs('the result of the last calculation'),
};

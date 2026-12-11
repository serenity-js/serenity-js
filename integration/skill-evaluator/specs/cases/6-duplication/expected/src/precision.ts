import { Ensure, equals, includes } from '@serenity-js/assertions';
import { Answerable, Question, Task, the } from '@serenity-js/core';
import { LastResponse, PostRequest, Send } from '@serenity-js/rest';

interface CalculatedExpressions {
    result: string[];
    error: string | null;
}

/** Calculates expressions with the math.js API, and answers questions about its answer to the last request. */
export const Calculator = {
    calculateToSignificantDigits: (expression: Answerable<string>, precision: Answerable<number>) =>
        Task.where(the`#actor calculates ${ expression } to ${ precision } significant digits`,
            Send.a(PostRequest.to('/v4').with(Question.fromObject({ expr: [ expression ], precision }))),
            Ensure.that(LastResponse.status(), equals(200)),
            Ensure.that(LastResponse.header('content-type'), includes('application/json')),
            Ensure.that(Calculator.error(), equals(null)),
            Ensure.that(Calculator.results().length, equals(1)),
        ),

    error: () =>
        LastResponse.body<CalculatedExpressions>().error.describedAs('the error'),

    results: () =>
        LastResponse.body<CalculatedExpressions>().result.describedAs('the results'),

    firstResult: () =>
        LastResponse.body<CalculatedExpressions>().result[0].describedAs('the first result'),
};

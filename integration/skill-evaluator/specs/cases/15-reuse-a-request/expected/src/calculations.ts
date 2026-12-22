import { Ensure, equals } from '@serenity-js/assertions';
import { Answerable, Question, Task, the } from '@serenity-js/core';
import { LastResponse, PostRequest, Send } from '@serenity-js/rest';

const RequestToCalculateExpressions = (expressions: Answerable<string[]>) =>
    PostRequest.to('/v4')
        .with(Question.fromObject({ expr: expressions }))
        .describedAs(the`a request to calculate ${ expressions }`);

export const CalculateExpressions = (expressions: Answerable<string[]>) =>
    Task.where(the`#actor calculates ${ expressions }`,
        Send.a(RequestToCalculateExpressions(expressions)),
        Ensure.that(LastResponse.status(), equals(200)),
    );

export const Results = () =>
    LastResponse.body<{ result: string[] }>().result.describedAs('the results');

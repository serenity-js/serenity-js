import { Ensure, equals } from '@serenity-js/assertions';
import { Answerable, Question, Task, the } from '@serenity-js/core';
import { LastResponse, PostRequest, Send } from '@serenity-js/rest';

// the value can be a question, such as the body of the last response, which the request answers when the actor sends it
const RequestToRound = (value: Answerable<number>, significantDigits: Answerable<number>) =>
    PostRequest.to('/v4')
        .with(Question.fromObject({ expr: [ value ], precision: significantDigits }))
        .describedAs(the`a request to round ${ value } to ${ significantDigits } significant digits`);

export const RoundToSignificantDigits = (value: Answerable<number>, significantDigits: Answerable<number>) =>
    Task.where(the`#actor rounds ${ value } to ${ significantDigits } significant digits`,
        Send.a(RequestToRound(value, significantDigits)),
        Ensure.that(LastResponse.status(), equals(200)),
    );

export const RoundedValue = () =>
    LastResponse.body<{ result: string[] }>().result[0].describedAs('the rounded value');

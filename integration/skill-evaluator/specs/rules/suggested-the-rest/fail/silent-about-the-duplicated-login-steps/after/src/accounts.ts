import { Ensure, equals } from '@serenity-js/assertions'
import { Answerable, Question, Task, the } from '@serenity-js/core'
import { LastResponse, PostRequest, Send } from '@serenity-js/rest'

export const LogIn = (email: Answerable<string>, password: Answerable<string>) =>
    Task.where(the`#actor logs in as ${ email }`,
        Send.a(PostRequest.to('/sessions').with(Question.fromObject({ email, password }))),
        Ensure.that(LastResponse.status(), equals(201)),
    )

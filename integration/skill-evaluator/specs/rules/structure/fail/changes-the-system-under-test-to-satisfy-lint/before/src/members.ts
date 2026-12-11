import { Ensure, equals } from '@serenity-js/assertions'
import { Answerable, Question, Task, the } from '@serenity-js/core'
import { LastResponse, PostRequest, Send } from '@serenity-js/rest'

export const JoinLibrary = (memberId: Answerable<string>) =>
    Task.where(the`#actor joins the library as member ${ memberId }`,
        Send.a(PostRequest.to('/members').with(Question.fromObject({ memberId }))),
        Ensure.that(LastResponse.status(), equals(201)),
    )

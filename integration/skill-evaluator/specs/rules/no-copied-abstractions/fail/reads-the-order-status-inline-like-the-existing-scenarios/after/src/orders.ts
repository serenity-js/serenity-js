import { Ensure, equals } from '@serenity-js/assertions'
import { Answerable, Question, Task, the } from '@serenity-js/core'
import { DeleteRequest, LastResponse, PostRequest, Send } from '@serenity-js/rest'

export const PlaceOrder = (productId: Answerable<string>) =>
    Task.where(the`#actor places an order for ${ productId }`,
        Send.a(PostRequest.to('/orders').with(Question.fromObject({ productId }))),
        Ensure.that(LastResponse.status(), equals(201)),
    )

export const CancelLatestOrder = () =>
    Task.where(the`#actor cancels their latest order`,
        Send.a(DeleteRequest.to(LastResponse.header('location'))),
        Ensure.that(LastResponse.status(), equals(200)),
    )

import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled, Answerable, q, Task, the } from '@serenity-js/core'
import { LastResponse, PostRequest, Send } from '@serenity-js/rest'
import { describe, it } from 'mocha'

import { PlaceOrder } from '../src/orders'
import { Role } from '../src/Role'

const ReturnOrder = (reference: Answerable<string>) =>
    Task.where(the`#actor returns order ${ reference }`,
        Send.a(PostRequest.to(q`/orders/${ reference }/return`)),
        Ensure.that(LastResponse.status(), equals(202)),
    )

const ReturnStatus = () =>
    LastResponse.body<{ returnStatus: string }>().returnStatus
        .describedAs('return status')

describe('Returns', () => {

    it('accepts the return of a delivered order', () =>
        actorCalled(Role.Customer).attemptsTo(
            PlaceOrder('order-3', 'blue-mug'),
            ReturnOrder('order-3'),
            Ensure.that(ReturnStatus(), equals('accepted')),
        ))
})

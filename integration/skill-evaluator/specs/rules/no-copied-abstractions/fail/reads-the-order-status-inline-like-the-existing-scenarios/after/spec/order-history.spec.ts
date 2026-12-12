import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { GetRequest, LastResponse, Send } from '@serenity-js/rest'
import { describe, it } from 'mocha'

import { CancelLatestOrder, PlaceOrder } from '../src/orders'
import { Role } from '../src/Role'

describe('Order history', () => {

    it('lists a new order as confirmed', () =>
        actorCalled(Role.Customer).attemptsTo(
            PlaceOrder('blue-mug'),
            Send.a(GetRequest.to('/orders')),
            Ensure.that(LastResponse.body<{ items: { productId: string, status: string }[] }>().items[0].status, equals('confirmed')),
        ))

    it('lists the product of a new order', () =>
        actorCalled(Role.Customer).attemptsTo(
            PlaceOrder('green-mug'),
            Send.a(GetRequest.to('/orders')),
            Ensure.that(LastResponse.body<{ items: { productId: string, status: string }[] }>().items[0].productId, equals('green-mug')),
        ))

    it('lists a cancelled order as cancelled', () =>
        actorCalled(Role.Customer).attemptsTo(
            PlaceOrder('red-mug'),
            CancelLatestOrder(),
            Send.a(GetRequest.to('/orders')),
            Ensure.that(LastResponse.body<{ items: { productId: string, status: string }[] }>().items[0].status, equals('cancelled')),
        ))
})

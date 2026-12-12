import { Ensure, equals } from '@serenity-js/assertions'
import { Answerable, q, Task, the } from '@serenity-js/core'
import { GetRequest, LastResponse, Send } from '@serenity-js/rest'

export class Store {
    static lookUp = (storeId: Answerable<string>) =>
        Task.where(the`#actor looks up store ${ storeId }`,
            Send.a(GetRequest.to(q`/stores/${ storeId }`)),
            Ensure.that(LastResponse.status(), equals(200)),
        )

    static openingHours = () =>
        LastResponse.body<{ openingHours: string }>().openingHours
            .describedAs('opening hours')
}

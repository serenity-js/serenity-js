import { Actor, Cast, configure, TakeNotes } from '@serenity-js/core'
import { CallAnApi } from '@serenity-js/rest'

import { Role } from '../../src/roles'

class Actors implements Cast {
    constructor(private readonly env: NodeJS.ProcessEnv) {
    }

    prepare(actor: Actor): Actor {
        switch (actor.name) {
            case Role.PaymentsClerk:
                return actor.whoCan(
                    CallAnApi.at(this.env.PAYMENTS_API_URL ?? 'http://localhost:3001/'),
                    TakeNotes.usingAnEmptyNotepad(),
                )
            default:
                return actor.whoCan(
                    CallAnApi.at(this.env.SHOP_API_URL ?? 'http://localhost:3000/'),
                    TakeNotes.usingAnEmptyNotepad(),
                )
        }
    }
}

configure({
    actors: new Actors(process.env),
    crew: [
        [ '@serenity-js/console-reporter', { theme: 'auto' } ],
    ],
})

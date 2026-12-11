import { Actor, Cast, configure, TakeNotes } from '@serenity-js/core'
import { CallAnApi } from '@serenity-js/rest'

import { ExchangeFiles } from '../../src/abilities/ExchangeFiles'

class Actors implements Cast {
    constructor(private readonly baseApiUrl: string) {
    }

    prepare(actor: Actor): Actor {
        return actor.whoCan(
            CallAnApi.at(this.baseApiUrl),
            ExchangeFiles.using(),
            TakeNotes.usingAnEmptyNotepad(),
        )
    }
}

configure({
    actors: new Actors(process.env.SHOP_API_URL ?? 'http://localhost:3000/'),
    crew: [
        [ '@serenity-js/console-reporter', { theme: 'auto' } ],
    ],
})

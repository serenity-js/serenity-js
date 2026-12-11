import { Actor, Cast, configure, TakeNotes } from '@serenity-js/core'
import { CallAnApi } from '@serenity-js/rest'

import { ExchangeFiles } from '../../src/abilities/ExchangeFiles'

class Actors implements Cast {
    constructor(private readonly env: NodeJS.ProcessEnv) {
    }

    prepare(actor: Actor): Actor {
        return actor.whoCan(
            CallAnApi.at(this.env.SHOP_API_URL ?? 'http://localhost:3000/'),
            ExchangeFiles.using(this.env.UPLOADS_DIR ?? 'uploads'),
            TakeNotes.usingAnEmptyNotepad(),
        )
    }
}

configure({
    actors: new Actors(process.env),
    crew: [
        [ '@serenity-js/console-reporter', { theme: 'auto' } ],
    ],
})

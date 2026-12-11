import { Actor, Cast, configure, TakeNotes } from '@serenity-js/core'
import { CallAnApi } from '@serenity-js/rest'

class Actors implements Cast {
    constructor(private readonly baseApiUrl: string) {
    }

    prepare(actor: Actor): Actor {
        return actor.whoCan(
            CallAnApi.at(this.baseApiUrl),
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

import { Actor, Cast, configure } from '@serenity-js/core'
import { CallAnApi } from '@serenity-js/rest'

class Actors implements Cast {
    constructor(private readonly env: NodeJS.ProcessEnv) {
    }

    prepare(actor: Actor): Actor {
        return actor.whoCan(
            CallAnApi.at(this.env.SHOP_API_URL ?? 'http://localhost:3000'),
        )
    }
}

configure({ actors: new Actors(process.env) })

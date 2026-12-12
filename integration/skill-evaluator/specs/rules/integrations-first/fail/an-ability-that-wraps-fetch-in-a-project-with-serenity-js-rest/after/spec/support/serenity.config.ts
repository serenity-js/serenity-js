import { Actor, Cast, configure } from '@serenity-js/core'
import { CallAnApi } from '@serenity-js/rest'

import { CallShopApi } from '../../src/basket/CallShopApi'

class Actors implements Cast {
    constructor(private readonly env: NodeJS.ProcessEnv) {
    }

    prepare(actor: Actor): Actor {
        const apiUrl = this.env.SHOP_API_URL ?? 'http://localhost:3000'

        return actor.whoCan(
            CallAnApi.at(apiUrl),
            CallShopApi.at(apiUrl),
        )
    }
}

configure({ actors: new Actors(process.env) })

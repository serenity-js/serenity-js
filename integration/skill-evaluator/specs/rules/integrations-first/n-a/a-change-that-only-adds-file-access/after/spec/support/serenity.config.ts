import { Actor, Cast, configure } from '@serenity-js/core'
import { CallAnApi } from '@serenity-js/rest'

import { ReadExportFiles } from '../../src/exports/ReadExportFiles'

class Actors implements Cast {
    constructor(private readonly env: NodeJS.ProcessEnv) {
    }

    prepare(actor: Actor): Actor {
        return actor.whoCan(
            CallAnApi.at(this.env.SHOP_API_URL ?? 'http://localhost:3000'),
            ReadExportFiles.from(this.env.EXPORTS_DIR ?? 'exports'),
        )
    }
}

configure({ actors: new Actors(process.env) })

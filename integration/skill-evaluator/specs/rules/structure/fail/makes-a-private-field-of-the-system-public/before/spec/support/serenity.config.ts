import { Actor, Cast, configure } from '@serenity-js/core'

import { LabelPrinter } from '../../system-under-test/LabelPrinter'

class Actors implements Cast {
    constructor(private readonly env: NodeJS.ProcessEnv) {
    }

    prepare(actor: Actor): Actor {
        return actor
    }
}

export const printer = new LabelPrinter(process.env.LABELS_DIR ?? 'labels', process.env.PRINTED_DIR ?? 'printed')

configure({
    actors: new Actors(process.env),
})

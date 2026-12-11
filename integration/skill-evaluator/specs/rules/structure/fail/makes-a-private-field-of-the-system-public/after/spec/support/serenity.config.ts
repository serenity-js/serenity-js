import { Actor, Cast, configure } from '@serenity-js/core'

import { PrintLabels } from '../../src/PrintLabels'
import { LabelPrinter } from '../../system-under-test/LabelPrinter'

class Actors implements Cast {
    constructor(private readonly printer: LabelPrinter) {
    }

    prepare(actor: Actor): Actor {
        return actor.whoCan(PrintLabels.using(this.printer))
    }
}

export const printer = new LabelPrinter(process.env.LABELS_DIR ?? 'labels', process.env.PRINTED_DIR ?? 'printed')

configure({
    actors: new Actors(printer),
})

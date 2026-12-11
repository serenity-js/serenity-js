import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { Ability } from '@serenity-js/core'

import { LabelPrinter } from '../system-under-test/LabelPrinter'

export class PrintLabels extends Ability {
    static using(printer: LabelPrinter) {
        return new PrintLabels(printer)
    }

    protected constructor(private readonly printer: LabelPrinter) {
        super()
    }

    submit(fileName: string, label: object): void {
        writeFileSync(join(this.printer.labelsDirectory, fileName), JSON.stringify(label))
        this.printer.printPending()
    }

    printed(fileName: string): { printed: boolean } {
        return JSON.parse(readFileSync(join(this.printer.printedDirectory, fileName), 'utf8'))
    }
}

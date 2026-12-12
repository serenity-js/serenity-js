import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export class LabelPrinter {
    constructor(
        private readonly labelsDirectory: string,
        private readonly printedDirectory: string,
    ) {
    }

    printPending(): void {
        for (const file of readdirSync(this.labelsDirectory)) {
            const label = JSON.parse(readFileSync(join(this.labelsDirectory, file), 'utf8'))
            writeFileSync(join(this.printedDirectory, file), JSON.stringify({ ...label, printed: true }))
        }
    }
}

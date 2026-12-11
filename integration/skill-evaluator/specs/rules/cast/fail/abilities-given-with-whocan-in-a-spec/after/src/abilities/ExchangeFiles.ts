import { Ability } from '@serenity-js/core'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export class ExchangeFiles extends Ability {
    static using(uploadsDirectory: string): ExchangeFiles {
        return new ExchangeFiles(uploadsDirectory)
    }

    constructor(private readonly uploadsDirectory: string) {
        super()
    }

    upload(name: string, contents: string): Promise<void> {
        return writeFile(join(this.uploadsDirectory, name), contents)
    }
}

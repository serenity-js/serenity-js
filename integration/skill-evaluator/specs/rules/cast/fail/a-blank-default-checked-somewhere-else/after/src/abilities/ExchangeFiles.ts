import { Ability } from '@serenity-js/core'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ensure, isNotBlank } from 'tiny-types'

export class ExchangeFiles extends Ability {
    static using(uploadsDirectory: string): ExchangeFiles {
        return new ExchangeFiles(uploadsDirectory)
    }

    constructor(private readonly uploadsDirectory: string) {
        super()
    }

    upload(name: string, contents: string): Promise<void> {
        const directory = ensure('UPLOADS_DIR', this.uploadsDirectory, isNotBlank())
        return writeFile(join(directory, name), contents)
    }
}

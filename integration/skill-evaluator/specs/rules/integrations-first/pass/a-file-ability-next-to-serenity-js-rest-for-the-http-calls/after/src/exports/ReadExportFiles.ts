import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { Ability } from '@serenity-js/core'

export class ReadExportFiles extends Ability {
    static from(directory: string): ReadExportFiles {
        return new ReadExportFiles(directory)
    }

    constructor(private readonly directory: string) {
        super()
    }

    async lines(fileName: string): Promise<string[]> {
        const contents = await readFile(join(this.directory, fileName), 'utf8')
        return contents.split('\n').filter(line => line.length > 0)
    }
}

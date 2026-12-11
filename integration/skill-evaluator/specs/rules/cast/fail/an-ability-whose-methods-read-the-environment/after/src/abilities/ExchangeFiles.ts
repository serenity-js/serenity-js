import { Ability } from '@serenity-js/core'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export class ExchangeFiles extends Ability {
    static inTheFileDrop(): ExchangeFiles {
        return new ExchangeFiles()
    }

    upload(name: string, contents: string): Promise<void> {
        return writeFile(join(process.env.UPLOADS_DIR ?? 'uploads', name), contents)
    }
}

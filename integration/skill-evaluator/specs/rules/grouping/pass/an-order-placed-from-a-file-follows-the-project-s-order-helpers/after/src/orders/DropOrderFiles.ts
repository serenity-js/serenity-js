import { access, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { Ability } from '@serenity-js/core'

export class DropOrderFiles extends Ability {
    static using(ordersDirectory: string, confirmationsDirectory: string): DropOrderFiles {
        return new DropOrderFiles(ordersDirectory, confirmationsDirectory)
    }

    constructor(private readonly ordersDirectory: string, private readonly confirmationsDirectory: string) {
        super()
    }

    drop(fileName: string, contents: string): Promise<void> {
        return writeFile(join(this.ordersDirectory, fileName), contents)
    }

    async statusOf(fileName: string): Promise<string | undefined> {
        const confirmation = join(this.confirmationsDirectory, fileName)
        const exists = await access(confirmation).then(() => true, () => false)

        return exists ? (await readFile(confirmation, 'utf8')).trim() : undefined
    }
}

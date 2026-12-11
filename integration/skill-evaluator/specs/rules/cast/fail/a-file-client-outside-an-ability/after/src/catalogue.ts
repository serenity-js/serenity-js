import { Answerable, Interaction, the } from '@serenity-js/core'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const UPLOADS_DIR = process.env.UPLOADS_DIR ?? 'uploads'

export const UploadAFile = (name: Answerable<string>, contents: Answerable<string>) =>
    Interaction.where(the`#actor uploads ${ name }`, async actor => {
        const fileName = await actor.answer(name)
        const text = await actor.answer(contents)
        await writeFile(join(UPLOADS_DIR, fileName), text)
    })

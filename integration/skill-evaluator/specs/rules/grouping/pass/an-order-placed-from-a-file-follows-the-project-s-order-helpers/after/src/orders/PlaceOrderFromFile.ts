import { isPresent } from '@serenity-js/assertions'
import { Answerable, Interaction, Task, the, Wait } from '@serenity-js/core'

import { DropOrderFiles } from './DropOrderFiles'
import { StatusOfOrderFromFile } from './StatusOfOrderFromFile'

const DropOrderFile = (fileName: Answerable<string>, contents: Answerable<string>) =>
    Interaction.where(the`#actor drops order file ${ fileName }`, async actor => {
        const name = await actor.answer(fileName)
        const text = await actor.answer(contents)

        await DropOrderFiles.as(actor).drop(name, text)
    })

export const PlaceOrderFromFile = (fileName: Answerable<string>, contents: Answerable<string>) =>
    Task.where(the`#actor places an order from file ${ fileName }`,
        DropOrderFile(fileName, contents),
        Wait.until(StatusOfOrderFromFile(fileName), isPresent()),
    )

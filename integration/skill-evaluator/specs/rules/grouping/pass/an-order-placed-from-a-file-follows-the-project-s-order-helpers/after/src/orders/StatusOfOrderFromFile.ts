import { Answerable, Question } from '@serenity-js/core'

import { DropOrderFiles } from './DropOrderFiles'

export const StatusOfOrderFromFile = (fileName: Answerable<string>) =>
    Question.about('the status of the order from the file', async actor => {
        const name = await actor.answer(fileName)
        return DropOrderFiles.as(actor).statusOf(name)
    })

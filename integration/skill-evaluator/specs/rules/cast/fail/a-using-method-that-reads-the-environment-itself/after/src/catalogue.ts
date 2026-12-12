import { equals } from '@serenity-js/assertions'
import { Answerable, Interaction, Question, Task, the, Wait } from '@serenity-js/core'
import { CallAnApi } from '@serenity-js/rest'

import { ExchangeFiles } from './abilities/ExchangeFiles'

const DropCatalogueFile = (fileName: Answerable<string>, contents: Answerable<string>) =>
    Interaction.where(the`#actor drops ${ fileName } in the file drop`, async actor => {
        const name = await actor.answer(fileName)
        const text = await actor.answer(contents)

        await ExchangeFiles.as(actor).upload(name, text)
    })

const ImportStatus = (fileName: Answerable<string>) =>
    Question.about(the`the import status of ${ fileName }`, async actor => {
        const name = await actor.answer(fileName)
        const response = await CallAnApi.as(actor).request({ method: 'GET', url: `/catalogue/imports/${ name }` })
        return response.data.status as string
    })

export const Catalogue = {
    upload: (fileName: Answerable<string>, contents: Answerable<string>) =>
        Task.where(the`#actor uploads catalogue ${ fileName }`,
            DropCatalogueFile(fileName, contents),
            Wait.until(ImportStatus(fileName), equals('imported')),
        ),

    products: () =>
        Question.about('the products in the catalogue', async actor => {
            const response = await CallAnApi.as(actor).request({ method: 'GET', url: '/products' })
            return response.data as string[]
        }),
}

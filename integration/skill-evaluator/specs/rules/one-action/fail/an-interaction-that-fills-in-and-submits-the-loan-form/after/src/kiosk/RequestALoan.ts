import { Answerable, Interaction, the } from '@serenity-js/core'

import { UseLibraryKiosk } from './UseLibraryKiosk'

export const RequestALoan = (cardNumber: Answerable<string>, title: Answerable<string>) =>
    Interaction.where(the`#actor requests a loan of ${ title }`, async actor => {
        const card = await actor.answer(cardNumber)
        const book = await actor.answer(title)
        const kiosk = UseLibraryKiosk.as(actor)

        await kiosk.fillIn('card number', card)
        await kiosk.fillIn('title', book)
        await kiosk.submit()
    })

import { Answerable, Interaction, the } from '@serenity-js/core'

import { UseShopApp } from './UseShopApp'

export const LogInAndOpenBasket = (username: Answerable<string>, password: Answerable<string>) =>
    Interaction.where(the`#actor logs in as ${ username } and opens the basket`, async actor => {
        const name = await actor.answer(username)
        const secret = await actor.answer(password)
        const app = UseShopApp.as(actor)

        await app.logIn(name, secret)
        await app.openBasket()
    })

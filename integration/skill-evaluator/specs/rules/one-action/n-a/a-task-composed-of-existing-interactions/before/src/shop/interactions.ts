import { Answerable, Interaction, the } from '@serenity-js/core'

import { UseShopApp } from './UseShopApp'

export const LogIn = (username: Answerable<string>, password: Answerable<string>) =>
    Interaction.where(the`#actor logs in as ${ username }`, async actor => {
        const name = await actor.answer(username)
        const secret = await actor.answer(password)

        await UseShopApp.as(actor).logIn(name, secret)
    })

export const OpenBasket = () =>
    Interaction.where(the`#actor opens the basket`, async actor => {
        await UseShopApp.as(actor).openBasket()
    })

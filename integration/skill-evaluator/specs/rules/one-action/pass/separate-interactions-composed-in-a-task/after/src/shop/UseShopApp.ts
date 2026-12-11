import { Ability } from '@serenity-js/core'

// a client of the shop's mobile app, which the Cast gives each actor
export interface ShopApp {
    logIn(username: string, password: string): Promise<void>
    openBasket(): Promise<void>
    basketItems(): Promise<string[]>
}

export class UseShopApp extends Ability {
    static using(app: ShopApp): UseShopApp {
        return new UseShopApp(app)
    }

    constructor(private readonly app: ShopApp) {
        super()
    }

    logIn(username: string, password: string): Promise<void> {
        return this.app.logIn(username, password)
    }

    openBasket(): Promise<void> {
        return this.app.openBasket()
    }

    basketItems(): Promise<string[]> {
        return this.app.basketItems()
    }
}

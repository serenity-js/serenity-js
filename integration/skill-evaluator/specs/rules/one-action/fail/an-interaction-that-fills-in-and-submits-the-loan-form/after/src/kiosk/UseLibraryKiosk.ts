import { Ability } from '@serenity-js/core'

// a client of the self-service kiosk's screen, which the Cast gives each actor
export interface Kiosk {
    fillIn(field: string, value: string): Promise<void>
    submit(): Promise<void>
    message(): Promise<string>
}

export class UseLibraryKiosk extends Ability {
    static using(kiosk: Kiosk): UseLibraryKiosk {
        return new UseLibraryKiosk(kiosk)
    }

    constructor(private readonly kiosk: Kiosk) {
        super()
    }

    fillIn(field: string, value: string): Promise<void> {
        return this.kiosk.fillIn(field, value)
    }

    submit(): Promise<void> {
        return this.kiosk.submit()
    }

    message(): Promise<string> {
        return this.kiosk.message()
    }
}

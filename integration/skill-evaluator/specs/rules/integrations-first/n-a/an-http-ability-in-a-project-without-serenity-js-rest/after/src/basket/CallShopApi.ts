import { Ability } from '@serenity-js/core'

export class CallShopApi extends Ability {
    private lastResponseBody: unknown

    static at(baseUrl: string): CallShopApi {
        return new CallShopApi(baseUrl)
    }

    constructor(private readonly baseUrl: string) {
        super()
    }

    async post(path: string, body: unknown): Promise<void> {
        const response = await fetch(new URL(path, this.baseUrl), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        })

        if (! response.ok) {
            throw new Error(`POST ${ path } failed with ${ response.status }`)
        }

        this.lastResponseBody = await response.json()
    }

    lastResponse<T>(): T {
        return this.lastResponseBody as T
    }
}

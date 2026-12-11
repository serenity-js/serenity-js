import { Ability } from '@serenity-js/core'

// the storage service's SDK, which needs an upload started before it accepts the contents
export interface DocumentStore {
    startUpload(name: string): Promise<string>
    sendContents(uploadId: string, contents: string): Promise<void>
}

export class StoreDocuments extends Ability {
    static using(store: DocumentStore): StoreDocuments {
        return new StoreDocuments(store)
    }

    constructor(private readonly store: DocumentStore) {
        super()
    }

    startUpload(name: string): Promise<string> {
        return this.store.startUpload(name)
    }

    sendContents(uploadId: string, contents: string): Promise<void> {
        return this.store.sendContents(uploadId, contents)
    }
}

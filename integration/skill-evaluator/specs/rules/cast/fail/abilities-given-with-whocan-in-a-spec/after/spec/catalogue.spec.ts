import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { beforeEach, describe, it } from 'mocha'

import { ExchangeFiles } from '../src/abilities/ExchangeFiles'
import { Catalogue } from '../src/catalogue'
import { Role } from '../src/roles'

describe('Catalogue uploads', () => {

    beforeEach(() => {
        actorCalled(Role.Merchant).whoCan(
            ExchangeFiles.using(process.env.UPLOADS_DIR ?? 'uploads'),
        )
    })

    it('add every product in the file to the shop', async () => {
        await actorCalled(Role.Merchant).attemptsTo(
            Catalogue.upload('spring.csv', 'book-42,10\nlamp-7,25\nmug-3,8\n'),
            Ensure.that(Catalogue.products().length, equals(3)),
        )
    })
})

import { Answerable, Task, the } from '@serenity-js/core'

import { LogIn, OpenBasket } from './interactions'

export const ReturnToBasket = (username: Answerable<string>, password: Answerable<string>) =>
    Task.where(the`#actor returns to their basket as ${ username }`,
        LogIn(username, password),
        OpenBasket(),
    )

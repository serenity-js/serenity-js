import { Cast, configure } from '@serenity-js/core';
import { ConsoleReporter } from '@serenity-js/console-reporter';
import { CallAnApi } from '@serenity-js/rest';

configure({
    actors: Cast.where(actor => actor.whoCan(
        CallAnApi.at(process.env.SHOP_API_URL ?? 'http://localhost:3000/api'),
    )),
    crew: [
        ConsoleReporter.forDarkTerminals(),
    ],
});

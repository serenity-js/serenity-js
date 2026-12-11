import { Cast, configure, StreamReporter } from '@serenity-js/core';
import { ConsoleReporter } from '@serenity-js/console-reporter';
import { CallAnApi } from '@serenity-js/rest';
import * as fs from 'fs';

configure({
    actors: Cast.where(actor => actor.whoCan(
        CallAnApi.at(process.env.SHOP_API_URL ?? 'http://localhost:3000/api'),
    )),
    crew: [
        ConsoleReporter.forDarkTerminals(),
        new StreamReporter(fs.createWriteStream('reports/events.ndjson')),
    ],
});

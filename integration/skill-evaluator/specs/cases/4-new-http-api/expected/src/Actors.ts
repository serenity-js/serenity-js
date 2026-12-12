import { Actor, Cast, TakeNotes } from '@serenity-js/core';
import { CallAnApi } from '@serenity-js/rest';
import { ensure, isNotBlank } from 'tiny-types';

export class Actors implements Cast {
    constructor(private readonly baseApiUrl: string, private readonly exchangeRatesApiUrl: string) {
        ensure('apiUrl', baseApiUrl, isNotBlank());
        ensure('exchangeRatesApiUrl', exchangeRatesApiUrl, isNotBlank());
    }

    prepare(actor: Actor): Actor {
        // an actor calls one API: Frankie checks exchange rates, and the others calculate with math.js
        return actor.whoCan(
            CallAnApi.at(actor.name === 'Frankie' ? this.exchangeRatesApiUrl : this.baseApiUrl),
            TakeNotes.usingAnEmptyNotepad()
        );
    }
}

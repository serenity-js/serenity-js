import { Question } from '../../../../src/screenplay/index.js';
import { PlayAGuitar } from '../abilities/index.js';

export const NumberOfGuitarStringsLeft = (): Question<Promise<number>> =>
    Question.about<number>('number of guitar strings left',
        actor => PlayAGuitar.as(actor).availableStrings().then(strings => strings.length),
    );

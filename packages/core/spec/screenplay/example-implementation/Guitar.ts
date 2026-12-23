import type { Chord } from './Chord.js';

export interface Guitar {
    play(chord: Chord): Promise<any>;
    availableStrings(): Promise<string[]>;
}

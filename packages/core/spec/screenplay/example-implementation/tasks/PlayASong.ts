import type { PerformsActivities} from '../../../../../core/src/screenplay/index.js';
import { Task } from '../../../../../core/src/screenplay/index.js';
import { PlayAChord } from '../interactions/index.js';
import type { MusicSheet } from '../MusicSheet.js';

export class PlayASong extends Task {
    static from(musicSheet: MusicSheet): PlayASong {
        return new PlayASong(musicSheet);
    }

    constructor(private readonly musicSheet: MusicSheet) {
        super(`#actor plays a song`);
    }

    performAs(actor: PerformsActivities): Promise<void> {
        return actor.attemptsTo(
            ...this.musicSheet.chords.map(chord => PlayAChord.of(chord)),
        );
    }
}

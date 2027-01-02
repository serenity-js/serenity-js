import { Cast, Notepad, TakeNotes } from '@serenity-js/core';
import type { ExtraBrowserContextOptions } from '@serenity-js/playwright';

export function CustomCast({ extraContextOptions, options }: { extraContextOptions: Partial<ExtraBrowserContextOptions>, options: Record<string, string> }) {
    return Cast.where(actor => actor.whoCan(
        TakeNotes.using(Notepad.with({
            extraContextOptions,
            options,
        }))),
    );
}

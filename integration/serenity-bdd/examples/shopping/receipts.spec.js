const
    { actorCalled, Interaction, Log } = require('@serenity-js/core'),
    { Photo } = require('@serenity-js/core/model');

// A 1x1 pixel PNG
const pixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const TakeScreenshotOfReceipt = () =>
    Interaction.where(`#actor takes a photo of the receipt`, actor => {
        actor.collect(Photo.fromBase64(pixel), 'Receipt');
    });

describe('Receipts', () => {

    it('can be photographed and logged @evidence', () =>
        actorCalled('Erin').attemptsTo(
            Log.the('milk', 'bread'),
            TakeScreenshotOfReceipt(),
        ));
});

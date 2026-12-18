const
    { ArtifactArchiver, configure } = require('@serenity-js/core'),
    { SerenityBDDReporter } = require('@serenity-js/serenity-bdd');

// The directory the Serenity/JS JSON reports and artifacts are written to
// is chosen by the spec that runs the examples
configure({
    crew: [
        ArtifactArchiver.storingArtifactsAt(process.env.SERENITY_REPORT_DIR),
        SerenityBDDReporter.fromJSON({ specDirectory: process.env.SERENITY_SPEC_DIR }),
    ],
});

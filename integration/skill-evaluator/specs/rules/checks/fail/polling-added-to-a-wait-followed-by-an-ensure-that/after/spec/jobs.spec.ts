actor.attemptsTo(
    Wait.until(LastJob.status(), equals('done'))
        .pollingEvery(Duration.ofSeconds(1)),
    Ensure.that(LastJob.result(), equals('4')),
)

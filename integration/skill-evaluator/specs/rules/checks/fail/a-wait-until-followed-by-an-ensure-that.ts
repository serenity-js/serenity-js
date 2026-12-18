actor.attemptsTo(
    Wait.until(LastJob.status(), equals('done')),
    Ensure.that(LastJob.result(), equals('4')),
)

actor.attemptsTo(
    Wait.until(LastJob.status(), equals('done')),
    Click(Refresh()),
    Ensure.that(LastJob.result(), equals('4')),
)

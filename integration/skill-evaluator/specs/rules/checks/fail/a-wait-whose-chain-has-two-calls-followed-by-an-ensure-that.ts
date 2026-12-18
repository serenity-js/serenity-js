actor.attemptsTo(
    Wait.until(LastJob.status(), equals('done')).pollingEvery(Duration.ofMillis(100)).describedAs('the job'),
    Ensure.that(LastJob.result(), equals('4')),
)

actor.attemptsTo(
    Wait.upTo(Duration.ofSeconds(5)).until(ResultFile(name), isPresent()),
    Ensure.that(ResultFile(name), equals('7')),
)

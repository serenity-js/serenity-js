List.of(examples).forEach(({ actor, item }) =>
    actor.attemptsTo(Check(item)),
)

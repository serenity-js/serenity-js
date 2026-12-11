List.of(examples).items.forEach(async example => {
    await actor.attemptsTo(Check(example))
})

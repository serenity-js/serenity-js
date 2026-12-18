examples.forEach(async example => {
    await actor.attemptsTo(Check(example))
})

const Dial = (n: Answerable<string>) => Interaction.where(the`#actor dials ${ n }`, async actor => {
    const number = await actor.answer(n)
    await MakePhoneCalls.as(actor).dial(number)
})
Ensure.that(Rate(), isGreaterThan(0))

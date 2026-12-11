const Dial = (n: Answerable<string>) => Interaction.where(the`#actor dials ${ n }`, async actor => {
    await MakePhoneCalls.as(actor).dial(await actor.answer(n))
})

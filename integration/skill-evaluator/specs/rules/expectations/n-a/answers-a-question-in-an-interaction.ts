const Dial = (n: Answerable<string>) => Interaction.where(the`#actor dials ${ n }`, async actor => {
    const number = await actor.answer(n)
})

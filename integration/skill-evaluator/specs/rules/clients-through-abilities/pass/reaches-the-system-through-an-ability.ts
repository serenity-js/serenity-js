const Press = (key: Answerable<string>) => Interaction.where(the`#actor presses ${ key }`, async actor => {
    const pressed = await actor.answer(key)
    await MakePhoneCalls.as(actor).press(pressed)
})

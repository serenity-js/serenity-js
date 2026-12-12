const Voicemails = (line: Answerable<string>) => Question.about('voicemails', actor =>
    actor.answer(line).then(answered => MakePhoneCalls.as(actor).voicemails(answered))
)

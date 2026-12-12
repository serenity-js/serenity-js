import { writeFileSync } from 'fs'
const Submit = (job: Answerable<string>) => Interaction.where(the`#actor submits ${ job }`, async actor => {
    writeFileSync('/jobs/1', await actor.answer(job))
})

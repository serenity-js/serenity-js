import { isPresent } from '@serenity-js/assertions';
import { Answerable, Duration, Interaction, Question, Task, the, Wait } from '@serenity-js/core';

import { UseJobFiles } from './UseJobFiles';

const SubmitAJobFile = (name: Answerable<string>, expression: Answerable<string>) =>
    Interaction.where(the`#actor submits a job file ${ name } to calculate ${ expression }`, async actor => {
        const fileName = await actor.answer(name);
        const job = await actor.answer(expression);
        await UseJobFiles.as(actor).writeJob(fileName, job);
    });

export const ResultFile = (name: Answerable<string>) =>
    Question.about(the`the result file ${ name }`, async actor => {
        const fileName = await actor.answer(name);
        return UseJobFiles.as(actor).readResult(fileName);
    });

export const CalculateUsingAJobFile = (name: Answerable<string>, expression: Answerable<string>) =>
    Task.where(the`#actor calculates ${ expression } using the job file ${ name }`,
        SubmitAJobFile(name, expression),
        // a job takes half a second: waiting up to 2 seconds gives up, and says why, well inside Mocha's 5-second timeout
        Wait.upTo(Duration.ofSeconds(2)).until(ResultFile(name), isPresent()),
    );

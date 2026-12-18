const CalculateInBackground = (expression: Answerable<string>) => Task.where(the`#actor calculates ${ expression }`, SubmitAJob(expression), Wait.until(LastJob.status(), equals('done')))
actor.attemptsTo(CalculateInBackground('2 + 2'), Ensure.that(LastJob.result(), equals('4')))

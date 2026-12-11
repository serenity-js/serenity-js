export class CalculationJobs {
    submit(expression: string) { setTimeout(() => this.results.set(expression, 4), 500) }
}
it('calculates in the background', () => actorCalled(Role.Analyst).attemptsTo(Wait.until(LastJob.status(), equals('done'))))

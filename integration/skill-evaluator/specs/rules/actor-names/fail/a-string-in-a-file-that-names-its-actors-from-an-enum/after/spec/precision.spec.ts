it('rounds a third', () => actorCalled(Role.Analyst).attemptsTo(CalculateToSignificantDigits('1 / 3', 3)))
it('rounds two thirds', () => actorCalled('Apisitt').attemptsTo(CalculateToSignificantDigits('2 / 3', 3)))

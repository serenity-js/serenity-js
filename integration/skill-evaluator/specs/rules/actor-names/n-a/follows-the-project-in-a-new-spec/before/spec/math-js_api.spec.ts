it('adds', () =>
    actorCalled('Apisitt').attemptsTo(Send.a(GetRequest.to('/v4?expr=2+2'))))

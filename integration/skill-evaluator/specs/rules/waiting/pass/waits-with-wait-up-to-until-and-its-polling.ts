Wait.upTo(Duration.ofSeconds(30)).until(LastJob.status(), equals('done')).pollingEvery(Duration.ofSeconds(1))

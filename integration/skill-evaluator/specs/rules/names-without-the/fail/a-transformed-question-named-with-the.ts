const SumOfTheResults = () =>
    LastResponse.body<{ result: string[] }>().result
        .as(results => results.reduce((total, result) => total + Number(result), 0))
        .describedAs('the sum of the results');

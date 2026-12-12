const Rate = () => Question.about('the rate', async actor => (await fetch('https://api.frankfurter.dev/v1/latest')).json())

const Rate = () => Question.about('the rate', async actor => {
    const response = await fetch('https://api.frankfurter.app/latest')
    return response.json()
})

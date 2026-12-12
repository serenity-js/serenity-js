import axios from 'axios'
const Rate = () => Question.about('the rate', async actor => (await axios.get(
    '/v1/latest',
)).data)

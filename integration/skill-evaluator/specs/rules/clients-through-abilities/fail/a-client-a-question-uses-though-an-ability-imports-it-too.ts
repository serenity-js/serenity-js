import axios from 'axios'
export class CheckExchangeRates extends Ability { latest() { return axios.get('/latest') } }
export const Rate = () => Question.about('the rate', async actor => (await axios.get('/latest')).data)

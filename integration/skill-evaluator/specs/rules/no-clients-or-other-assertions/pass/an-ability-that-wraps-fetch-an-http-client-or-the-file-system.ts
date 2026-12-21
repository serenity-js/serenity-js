import axios from 'axios'
import { readFile } from 'fs/promises'
export class CheckExchangeRates extends Ability {
    async latest(base: string) { return (await fetch(`https://api.frankfurter.dev/v1/latest?base=${ base }`)).json() }
    async history(base: string) { return (await axios.get(`/history?base=${ base }`)).data }
    async saved() { return readFile('rates.json', 'utf8') }
}
const Rate = () => Question.about('the rate', actor => CheckExchangeRates.as(actor).latest('EUR'))

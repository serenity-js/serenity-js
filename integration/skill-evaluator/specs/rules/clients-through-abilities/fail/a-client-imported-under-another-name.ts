import { readFileSync as read } from 'fs'
const Result = () => Question.about('the result', actor => read('results/1', 'utf8'))

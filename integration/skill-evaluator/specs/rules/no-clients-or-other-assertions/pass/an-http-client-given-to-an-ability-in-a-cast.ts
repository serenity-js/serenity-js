import axios from 'axios'
export class Actors implements Cast {
    prepare(actor: Actor): Actor {
        return actor.whoCan(CallAnApi.using(axios.create({ baseURL: process.env.BASE_API_URL })))
    }
}

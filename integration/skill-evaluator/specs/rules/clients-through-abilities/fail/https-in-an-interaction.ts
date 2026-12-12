import * as https from 'https'
const Ping = () => Interaction.where(the`#actor pings`, async actor => {
    https.get('https://example.org')
})

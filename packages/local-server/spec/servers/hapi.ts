// https://github.com/hapijs/hapi

import https from 'node:https';

import hapi from '@hapi/hapi';

export default {
    node: '>= 8.12',
    description: 'Hapi app',
    // Hapi types its `server.listener` as an `http.Server`, even when the server is configured with `tls` options.
    // Giving Hapi an `https.Server` to use as the listener lets the spec hand that very server to Serenity/JS.
    handler: (tls: https.ServerOptions): https.Server => {
        const listener = https.createServer(tls);
        const server = new hapi.Server({ listener, tls });

        server.route({ method: 'GET', path: '/', handler: (request, h) => 'Hello World!' });

        return listener;
    },
};

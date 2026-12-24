// https://github.com/expressjs/express
import express from 'express';

export default {
    node: '>= 6.9',
    description: 'Express app',
    handler: (): express.Express => express().
        get('/', (request: express.Request, response: express.Response) => {
            response.status(200).send('Hello World!');
        }),
};

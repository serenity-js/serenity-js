import { Ensure, equals } from '@serenity-js/assertions';
import { actorCalled, Cast, configure, engage, Notepad,notes, Question, TakeNotes } from '@serenity-js/core';
import { LocalServer, ManageALocalServer, StartLocalServer, StopLocalServer } from '@serenity-js/local-server';
import { CallAnApi, LastResponse, PatchRequest, PostRequest, PutRequest, Send } from '@serenity-js/rest';
import type * as http from 'http';
import { afterEach, before, beforeEach, describe, it } from 'mocha';

/**
 * Replies with the raw body and the content type of the request it has received
 */
function server(request: http.IncomingMessage, response: http.ServerResponse) {
    const chunks: Buffer[] = [];

    request.on('data', chunk => chunks.push(chunk));
    request.on('end', () => {
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({
            body: Buffer.concat(chunks).toString('utf8'),
            contentType: request.headers['content-type'] ?? null,
        }));
    });
}

interface LocalServers {
    serverUrl: string;
}

const json = 'application/json';
const form = 'application/x-www-form-urlencoded';

const methods = [
    { name: 'POST',  request: PostRequest },
    { name: 'PUT',   request: PutRequest },
    { name: 'PATCH', request: PatchRequest },
];

interface Sent {
    description: string;
    body?: () => any;           // a function, so that a body made of questions is created inside a test
    received: { body: string, contentType: string };
}

const sent: Sent[] = [
    { description: '0',      body: () => 0,       received: { body: '0',     contentType: json } },
    { description: '5',      body: () => 5,       received: { body: '5',     contentType: json } },
    { description: 'false',  body: () => false,   received: { body: 'false', contentType: json } },
    { description: 'true',   body: () => true,    received: { body: 'true',  contentType: json } },
    { description: 'null',   body: () => null,    received: { body: 'null',  contentType: json } },
    { description: `''`,     body: () => '',       received: { body: '',      contentType: form } },
    {
        description: 'a body given by a question',
        body: () => Question.about('the body', actor => ({ name: 'apple' })),
        received: { body: JSON.stringify({ name: 'apple' }), contentType: json },
    },
    {
        description: 'an object with answerables nested at more than one level',
        body: () => ({
            name:     Question.about('name', actor => 'apple'),
            supplier: {
                name:    Question.about('supplier name', actor => 'Acme'),
                address: { city: Question.about('city', actor => 'London') },
            },
            tags:     [ 'fruit', Question.about('tag', actor => 'red'), [ Question.about('nested tag', actor => 'sweet') ] ],
            price:    2.5,
        }),
        received: {
            body: JSON.stringify({
                name:     'apple',
                supplier: { name: 'Acme', address: { city: 'London' } },
                tags:     [ 'fruit', 'red', [ 'sweet' ] ],
                price:    2.5,
            }),
            contentType: json,
        },
    },
    { description: 'no body', received: { body: '', contentType: form } },
];

describe('Serenity/JS REST', function () {

    this.timeout(30_000);

    describe('request bodies', () => {

        before(() => {
            configure({
                crew: [
                    '@serenity-js/console-reporter',
                ],
            });
        });

        beforeEach(async () => {
            const notepad = Notepad.empty<LocalServers>();

            engage(Cast.where(actor => ({
                Serverin: actor.whoCan(
                    ManageALocalServer.runningAHttpListener(server),
                    TakeNotes.using(notepad),
                ),
            }[actor.name] || actor.whoCan(
                TakeNotes.using(notepad),
                CallAnApi.at(notepad.get('serverUrl')),
            ))));

            await actorCalled('Serverin').attemptsTo(
                StartLocalServer.onRandomPort(),
                notes<LocalServers>().set('serverUrl', LocalServer.url()),
            );
        });

        afterEach(async () => {
            await actorCalled('Serverin').attemptsTo(StopLocalServer.ifRunning());
        });

        for (const { name, request } of methods) {
            describe(`${ name } request`, () => {
                for (const { description, body, received } of sent) {
                    it(`sends ${ description }`, async () => {
                        await actorCalled('Apisitt').attemptsTo(
                            Send.a(body ? request.to('/products').with(body()) : request.to('/products')),
                            Ensure.that(LastResponse.body(), equals(received)),
                        );
                    });
                }
            });
        }
    });
});

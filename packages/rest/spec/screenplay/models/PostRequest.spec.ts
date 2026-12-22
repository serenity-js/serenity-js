import { Readable } from 'node:stream';

import { actorCalled, engage, LogicError, q, Question } from '@serenity-js/core';
import { AxiosHeaders } from 'axios';
import { beforeEach, describe, it } from 'mocha';
import { given } from 'mocha-testdata';

import { PostRequest } from '../../../src/index.js';
import { actors } from '../../actors.js';
import { expect } from '../../expect.js';

describe('PostRequest', () => {

    beforeEach(() => {
        const context = actors();
        engage(context.actors);
    });

    it('represents an Axios request', async () => {
        const result = await actorCalled('Apisitt').answer(
            PostRequest.to('/products/2')
        );

        expect(result).to.deep.equal({
            method: 'POST',
            url: '/products/2',
        });
    });

    it('can have a request body', async () => {
        const result = await actorCalled('Apisitt').answer(
            PostRequest.to('/products/2').with({ name: 'apple' })
        );

        expect(result).to.deep.equal({
            method: 'POST',
            url: '/products/2',
            data: { name: 'apple' },
        });
    });

    given([
        { description: '0',     body: 0,     json: '0' },
        { description: '5',     body: 5,     json: '5' },
        { description: 'false', body: false, json: 'false' },
        { description: 'true',  body: true,  json: 'true' },
        { description: 'null',  body: null,  json: 'null' },
    ]).
    it('sends a number, boolean or null request body as JSON', async ({ body, json }) => {
        const result = await actorCalled('Apisitt').answer(
            PostRequest.to('/products/2').with(body)
        );

        expect(result).to.deep.equal({
            method: 'POST',
            url: '/products/2',
            data: json,
            headers: { 'Content-Type': 'application/json' },
        });
    });

    it('sends a primitive request body provided by a question as JSON', async () => {
        const result = await actorCalled('Apisitt').answer(
            PostRequest.to('/products/2').with(Question.about('body', actor => 0))
        );

        expect(result).to.have.property('data', '0');
        expect(result).to.have.nested.property('headers.Content-Type', 'application/json');
    });

    it('keeps the other headers when sending a primitive request body as JSON', async () => {
        const result = await actorCalled('Apisitt').answer(
            PostRequest.to('/products/2').with(0).using({ headers: { Accept: 'text/plain' } })
        );

        expect(result).to.have.property('headers').that.deep.equals({
            Accept: 'text/plain',
            'Content-Type': 'application/json',
        });
    });

    given([
        { description: 'Content-Type',  header: 'Content-Type' },
        { description: 'content-type',  header: 'content-type' },
    ]).
    it('leaves a primitive request body alone when the request sets its own content type', async ({ header }) => {
        const result = await actorCalled('Apisitt').answer(
            PostRequest.to('/products/2').with(0).using({ headers: { [header]: 'text/plain' } })
        );

        expect(result).to.deep.equal({
            method: 'POST',
            url: '/products/2',
            data: 0,
            headers: { [header]: 'text/plain' },
        });
    });

    given([
        { description: 'undefined', value: undefined },
        { description: 'null',      value: null },
        { description: 'empty',     value: '' },
    ]).
    it('sends a primitive request body as JSON when the content type is left blank', async ({ value }) => {
        const result = await actorCalled('Apisitt').answer(
            PostRequest.to('/products/2').with(0).using({ headers: { 'content-type': value as any, Accept: 'text/plain' } })
        );

        expect(result).to.have.property('data', '0');
        expect(result).to.have.property('headers').that.deep.equals({
            Accept: 'text/plain',
            'Content-Type': 'application/json',
        });
    });

    it('sends a primitive request body as JSON when the headers are an AxiosHeaders instance', async () => {
        const result = await actorCalled('Apisitt').answer(
            PostRequest.to('/products/2').with(0).using({ headers: new AxiosHeaders({ Accept: 'text/plain' }) })
        );

        expect(result).to.have.property('data', '0');
        expect(result).to.have.property('headers').that.deep.equals({
            Accept: 'text/plain',
            'Content-Type': 'application/json',
        });
    });

    it('leaves a primitive request body alone when the headers are an AxiosHeaders instance with a content type', async () => {
        const result = await actorCalled('Apisitt').answer(
            PostRequest.to('/products/2').with(0).using({ headers: new AxiosHeaders({ 'Content-Type': 'text/plain' }) })
        );

        expect(result).to.have.property('data', 0);
    });

    it('leaves an empty string request body as it is', async () => {
        const result = await actorCalled('Apisitt').answer(
            PostRequest.to('/products/2').with('')
        );

        expect(result).to.deep.equal({ method: 'POST', url: '/products/2', data: '' });
    });

    it('sends no request body when none is provided', async () => {
        const result = await actorCalled('Apisitt').answer(
            PostRequest.to('/products/2')
        );

        expect(result).to.not.have.property('data');
    });

    describe('when the request body contains answerables', () => {

        const name = Question.about('name', actor => 'apple');

        it('resolves them in a plain object', async () => {
            const result = await actorCalled('Apisitt').answer(
                PostRequest.to('/products/2').with({ name })
            );

            expect(result).to.have.property('data').that.deep.equals({ name: 'apple' });
        });

        it('resolves them at any depth of nested objects and arrays', async () => {
            const result = await actorCalled('Apisitt').answer(
                PostRequest.to('/products/2').with({
                    product: {
                        name,
                        tags: [ 'fruit', Question.about('tag', actor => 'red'), [ name ] ],
                    },
                    count: 2,
                })
            );

            expect(result).to.have.property('data').that.deep.equals({
                product: {
                    name: 'apple',
                    tags: [ 'fruit', 'red', [ 'apple' ] ],
                },
                count: 2,
            });
        });

        it('resolves them in an array', async () => {
            const result = await actorCalled('Apisitt').answer(
                PostRequest.to('/products/2').with([ name, { name } ])
            );

            expect(result).to.have.property('data').that.deep.equals([ 'apple', { name: 'apple' } ]);
        });

        it('fails with a meaningful error when the request body contains cyclic references', async () => {
            const body: any = { name };
            body.self = body;

            await expect(actorCalled('Apisitt').answer(PostRequest.to('/products/2').with(body)))
                .to.be.rejectedWith(LogicError, 'cyclic references');
        });

        it('fails with a meaningful error when the request body references itself several times', async () => {
            const body: any = {};
            body.first = body;
            body.second = body;

            await expect(actorCalled('Apisitt').answer(PostRequest.to('/products/2').with(body)))
                .to.be.rejectedWith(LogicError, 'cyclic references');
        });

        it('resolves an object referenced more than once, as long as it is not a cycle', async () => {
            const shared = { name };

            const result = await actorCalled('Apisitt').answer(
                PostRequest.to('/products/2').with({ first: shared, second: [ shared ] })
            );

            expect(result).to.have.property('data').that.deep.equals({ first: { name: 'apple' }, second: [ { name: 'apple' } ] });
        });

        it('leaves Buffer, FormData, URLSearchParams, streams and other objects as they are', async () => {
            const
                buffer = Buffer.from('apple'),
                formData = new FormData(),
                searchParameters = new URLSearchParams({ name: 'apple' }),
                stream = Readable.from([ 'apple' ]),
                date = new Date(0);

            const result = await actorCalled('Apisitt').answer(
                PostRequest.to('/products/2').with({ buffer, formData, searchParameters, stream, date, name })
            );

            const data = (result as any).data;

            expect(data.buffer).to.equal(buffer);
            expect(data.formData).to.equal(formData);
            expect(data.searchParameters).to.equal(searchParameters);
            expect(data.stream).to.equal(stream);
            expect(data.date).to.equal(date);
            expect(data.name).to.equal('apple');
        });

        it('leaves a Buffer, FormData, URLSearchParams or stream body as it is', async () => {
            const
                buffer = Buffer.from('apple'),
                formData = new FormData(),
                searchParameters = new URLSearchParams({ name: 'apple' }),
                stream = Readable.from([ 'apple' ]);

            for (const body of [ buffer, formData, searchParameters, stream ]) {
                const result = await actorCalled('Apisitt').answer(PostRequest.to('/products/2').with(body));

                expect((result as any).data).to.equal(body);
            }
        });
    });

    it('allows for additional request properties to be specified', async () => {
        const result = await actorCalled('Apisitt').answer(
            PostRequest.to('/products/2')
                .with({ name: 'apple' })
                .using({
                    headers: {
                        Accept: 'application/json',
                    },
                })
        );

        expect(result).to.deep.equal({
            method: 'POST',
            url: '/products/2',
            headers: {
                Accept: 'application/json',
            },
            data: { name: 'apple' },
        });
    });

    it('accepts dynamic records', async () => {
        const result = await actorCalled('Apisitt').answer(
            PostRequest.to('/products/2')
                .with({ name: 'apple' })
                .using({
                    headers: {
                        Authorization: q`Bearer ${ Question.about('token', actor => 'some-token') }`,
                    },
                })
        );

        expect(result).to.deep.equal({
            method: 'POST',
            url: '/products/2',
            headers: {
                Authorization: 'Bearer some-token',
            },
            data: { name: 'apple' },
        });
    });

    it('provides a sensible description of the interaction being performed', () => {
        expect(PostRequest.to('/products/2').toString())
            .to.equal(`a POST request to '/products/2'`);
    });
});

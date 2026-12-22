import { Readable } from 'node:stream';

import { actorCalled, engage, LogicError, q, Question } from '@serenity-js/core';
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
        { description: '0',     body: 0 },
        { description: `''`,    body: '' },
        { description: 'false', body: false },
        { description: 'null',  body: null },
    ]).
    it('sends a falsy request body', async ({ body }) => {
        const result = await actorCalled('Apisitt').answer(
            PostRequest.to('/products/2').with(body)
        );

        expect(result).to.have.property('data', body);
    });

    it('sends a falsy request body provided by a question', async () => {
        const result = await actorCalled('Apisitt').answer(
            PostRequest.to('/products/2').with(Question.about('body', actor => 0))
        );

        expect(result).to.have.property('data', 0);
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

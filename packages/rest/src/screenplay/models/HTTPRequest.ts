import type { Answerable, AnswersQuestions, UsesAbilities, WithAnswerableProperties } from '@serenity-js/core';
import { LogicError, Question } from '@serenity-js/core';
import { d } from '@serenity-js/core/io';
import type { AxiosRequestConfig } from 'axios';
import { isRecord } from 'tiny-types/lib/objects/isRecord.js';

/**
 * HTTP Request sent by the [`Actor`](https://serenity-js.org/api/core/class/Actor/)
 * using the [interaction](https://serenity-js.org/api/core/class/Interaction/) to [`Send`](https://serenity-js.org/api/rest/class/Send/)
 *
 * @group Models
 */
export abstract class HTTPRequest extends Question<Promise<AxiosRequestConfig>> {

    /**
     * @param [resourceUri]
     *  URL to which the request should be sent
     *
     * @param [data]
     *  Request body to be sent as part of the Put, Post or Patch request.
     *  Any falsy value, such as `0`, `''`, `false` or `null`, is sent as the body; only `undefined` means no body.
     *  A number, boolean or `null` is sent as JSON, with the `Content-Type: application/json` header,
     *  unless the request sets its own content type in its `headers`.
     *  With a non-JSON content type, a number, boolean or `null` is not converted: `5` fails, and `0`, `false` and `null`
     *  are sent empty. Send such a body as a string instead, e.g. `String(5)`.
     *  A content type set only in the defaults of the `CallAnApi` ability is overridden.
     *  When the body is an object or an array, any [`Answerable`](https://serenity-js.org/api/core/#Answerable)
     *  nested in it, at any depth, is resolved before the request is sent.
     *  Other values, such as `Buffer`, `FormData`, `URLSearchParams` or streams, are sent as they are.
     *
     * @param {Answerable<WithAnswerableProperties<AxiosRequestConfig>>} [config]
     *  Axios request configuration, which can be used to override the defaults
     *  provided when the [ability](https://serenity-js.org/api/core/class/Ability/) to [`CallAnApi`](https://serenity-js.org/api/rest/class/CallAnApi/) is instantiated
     */
    protected constructor(
        protected readonly resourceUri?: Answerable<string>,
        protected readonly data?: Answerable<any>,
        protected readonly config?: Answerable<WithAnswerableProperties<AxiosRequestConfig>>,
    ) {
        super(`${ HTTPRequest.requestDescription(new.target.name) } to ${ d`${ resourceUri }` }`);
    }

    /**
     * @inheritDoc
     */
    answeredBy(actor: AnswersQuestions & UsesAbilities): Promise<AxiosRequestConfig> {
        return Promise.all([
            this.resourceUri ? actor.answer(this.resourceUri)   : Promise.resolve(void 0),
            this.config      ? actor.answer(this.config)        : Promise.resolve({}),
            this.data !== undefined ? recursivelyAnswer(actor, this.data) : Promise.resolve(void 0),
        ]).
        then(([url, config, data]) =>

            Object.assign(
                {},
                { url, data },
                config,
                { method: HTTPRequest.httpMethodName(this.constructor.name) },
            ),
        ).
        then(config => withJsonPrimitiveBody(config)).
        then(config =>

            Object.keys(config).reduce((acc, key) => {
                if (config[key] !== undefined && (config[key] !== null || key === 'data')) {
                    acc[key] = config[key];
                }
                return acc;
            }, {})
        );
    }

    /**
     * Determines the request method based on the name of the request class.
     * For example: GetRequest => GET, PostRequest => POST, etc.
     */
    private static httpMethodName(className: string): string {
        return className.replace(/Request/, '').toUpperCase();
    }

    /**
     * A human-readable description of the request, such as "a GET request", "an OPTIONS request", etc.
     */
    private static requestDescription(className: string): string {
        const
            vowels = [ 'A', 'E', 'I', 'O', 'U' ],
            method = HTTPRequest.httpMethodName(className);

        return `${ ~vowels.indexOf(method[0]) ? 'an' : 'a' } ${ method } request`;
    }
}

/**
 * Axios's Node adapter drops a falsy body and rejects any primitive other than a string,
 * so a number, boolean or `null` body is serialised to JSON and sent with the `Content-Type: application/json` header,
 * unless the request sets a content type of its own, in which case the request is left alone.
 */
function withJsonPrimitiveBody(config: AxiosRequestConfig): AxiosRequestConfig {
    const data = config.data;

    if (! (data === null || typeof data === 'number' || typeof data === 'boolean')) {
        return config;
    }

    const headers = toPlainHeaders(config.headers);

    if (Object.entries(headers).some(([ name, value ]) => isContentType(name) && typeof value === 'string' && value !== '')) {
        return config;
    }

    const otherHeaders = Object.fromEntries(Object.entries(headers).filter(([ name ]) => ! isContentType(name)));

    return {
        ...config,
        data:    JSON.stringify(data),
        headers: { ...otherHeaders, 'Content-Type': 'application/json' },
    };
}

function isContentType(headerName: string): boolean {
    return headerName.toLowerCase() === 'content-type';
}

function toPlainHeaders(headers: unknown): Record<string, unknown> {
    if (hasToJSON(headers)) {
        return headers.toJSON();
    }

    return isRecord(headers) ? headers : {};
}

function hasToJSON(value: unknown): value is { toJSON(): Record<string, unknown> } {
    return typeof value === 'object' && value !== null && typeof (value as { toJSON?: unknown }).toJSON === 'function';
}

/**
 * Answers the `answerable`, and then any answerables nested at any depth
 * in the plain objects and arrays it resolves to.
 * Any other values, such as Buffer, FormData, URLSearchParams or streams, are left as they are.
 *
 * @param actor
 * @param answerable
 * @param ancestors
 *  The objects and arrays being resolved that contain the `answerable`, used to detect cyclic references
 */
async function recursivelyAnswer(actor: AnswersQuestions & UsesAbilities, answerable: Answerable<any>, ancestors: ReadonlySet<unknown> = new Set()): Promise<any> {
    const answer = await actor.answer(answerable);

    if (! (Array.isArray(answer) || isRecord(answer))) {
        return answer;
    }

    if (ancestors.has(answer)) {
        throw new LogicError(`The request body contains cyclic references`);
    }

    const path = new Set(ancestors).add(answer);

    if (Array.isArray(answer)) {
        return Promise.all(answer.map(item => recursivelyAnswer(actor, item, path)));
    }

    return Object.fromEntries(
        await Promise.all(
            Object.entries(answer).map(async ([ key, value ]) => [ key, await recursivelyAnswer(actor, value, path) ])
        )
    );
}

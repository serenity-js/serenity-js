/**
 * Whether a request's `Host` header names this server: 127.0.0.1 or localhost, on the port it listens on. A web page can
 * reach a server on 127.0.0.1 through any name that resolves to it, but its request says the name it used.
 */
export function isOwnHost(host: string | undefined, port: number): boolean {
    return host !== undefined && [ `127.0.0.1:${ port }`, `localhost:${ port }` ].includes(host.toLowerCase());
}

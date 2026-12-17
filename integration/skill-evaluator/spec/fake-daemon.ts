// A stand-in for startDaemon, for the specs of the logic that starts, waits for, and stops a daemon, such as the local API
// server: it starts nothing, and prints and exits when a spec says so, so those specs need no port, or process.
import type { Daemon } from '../src/child-processes.ts';

/** A daemon a spec controls: what it prints, and when it exits */
export class FakeDaemon implements Daemon {

    readonly pid = 4242;
    /** How many times the logic under test stopped it */
    stopCalls = 0;
    readonly exited: Promise<number | null>;

    private printed = '';
    private readonly listeners: Array<(chunk: string, stream: 'stdout' | 'stderr') => void> = [];
    private exit!: (code: number | null) => void;
    private hasExited = false;

    constructor() {
        this.exited = new Promise(resolve => this.exit = resolve);
    }

    output(): string {
        return this.printed;
    }

    onOutput(listener: (chunk: string, stream: 'stdout' | 'stderr') => void): void {
        this.listeners.push(listener);
    }

    /** What it prints, as it would on its stdout or its stderr */
    print(text: string, stream: 'stdout' | 'stderr' = 'stdout'): void {
        if (this.hasExited) {
            // startDaemon resolves `exited` once everything the process printed has arrived, so nothing follows it
            throw new Error('a daemon prints nothing once it has exited');
        }
        this.printed += text;
        this.listeners.forEach(listener => listener(text, stream));
    }

    /** Exits, as a process that was killed, or exited by itself, would, with `code` */
    exitsWith(code: number | null): void {
        this.hasExited = true;
        this.exit(code);
    }

    get running(): boolean {
        return ! this.hasExited;
    }

    stop(): Promise<void> {
        this.stopCalls++;
        if (! this.hasExited) {
            this.exitsWith(null);
        }
        return this.exited.then(() => undefined);
    }
}

export interface StartedDaemon {
    command: string;
    args: string[];
    env: NodeJS.ProcessEnv;
    daemon: FakeDaemon;
}

/**
 * A startDaemon that starts a FakeDaemon, and says which, with what: by default one that prints the line the local API
 * server prints once it listens, `listening on <port>`, as soon as its caller has had time to listen for it.
 */
export function fakeDaemons({ ready = true }: { ready?: boolean } = {}): { startDaemon: (command: string, args: string[], env: NodeJS.ProcessEnv) => FakeDaemon, started: StartedDaemon[] } {
    const started: StartedDaemon[] = [];
    return {
        started,
        startDaemon: (command, args, env) => {
            const daemon = new FakeDaemon();
            started.push({ command, args, env, daemon });
            if (ready) {
                queueMicrotask(() => daemon.print(`listening on ${ args[args.indexOf('--port') + 1] }\n`));
            }
            return daemon;
        },
    };
}

// The specs that need a port: they start a server, or reach one, on 127.0.0.1. A sandbox that doesn't let a process
// listen, such as Kiro's, skips them; everywhere else, they run, and bin/check-skipped-specs.ts fails a run that skipped
// any, unless it's told, with --may-skip, that the machine can't listen.
import { createServer } from 'node:net';

import { describe } from 'vitest';

/** The name of the describe that holds them, which `--may-skip` names */
export const NEEDING_A_PORT = 'needing a port';

/** Whether a process may listen on 127.0.0.1 here */
const canListen = await new Promise<boolean>(resolve => {
    const probe = createServer();
    probe.once('error', () => resolve(false));
    probe.listen(0, '127.0.0.1', () => probe.close(() => resolve(true)));
});

/** A describe, named NEEDING_A_PORT, that runs where a process may listen, and is skipped where it may not. */
export function describeNeedingAPort(specs: () => void): void {
    describe.skipIf(! canListen)(NEEDING_A_PORT, specs);
}

// Reads the event streams of Kiro and GitHub Copilot CLI: which skill files each run read, and what it cost.
//
// Copilot's JSONL, from `copilot -p --output-format json`, has the session events that the Copilot SDK documents at
// https://docs.github.com/en/copilot/how-tos/copilot-sdk/use-copilot-sdk/streaming-events: each a `type` and a `data`
// payload, such as tool.execution_start and tool.execution_complete, and a final `result` record. Kiro's format isn't
// documented, beyond "one JSON object per line"; parseKiroStream follows the streams recorded so far, which are
// the Agent Client Protocol (ACP) in JSONL. Both parsers refuse a stream they don't recognise, so a format that differs
// from what they assume stops the scoring instead of counting as a run that read no skills. A read only counts when
// its tool call succeeded: a tool.execution_complete with `success: true`, and exit code 0 for a shell command, in
// Copilot's stream; a tool call whose last status is completed in Kiro's. The Kiro fixtures are recorded streams,
// trimmed. Copilot's recorded streams are copilot-cli.auto-mode.jsonl, a run with tool calls under Copilot 1.0.114,
// copilot-cli.tests-call-no-api.jsonl, one whose test calls' output is kept, and copilot-cli.model-not-available.jsonl,
// a session that failed before it started. copilot-cli.synthetic.jsonl is written
// by hand, in the recorded events' shapes, and keeps what 1.0.114 doesn't send but its documentation does:
// assistant.usage events, with their tokens. 1.0.114 names the model in model.call_start and
// session.auto_mode_resolved instead, and reports no tokens.
import { COPILOT_NETWORK_BLOCK, isSpawnFailure, pathsIn, runsTheTests, SandboxDenial } from './sandbox-denials.ts';
import { ShellCommand } from './shell-command.ts';
import { escaped, type SkillDirectories } from './skill-directories.ts';

export type ReadVia = 'read' | 'skill-tool' | 'shell';

export interface SkillRead {
    /** The skill file, as `<skill>/<file>`, e.g. `serenity-js-screenplay/references/tasks.md` */
    file: string;
    via: ReadVia;
}

export interface Tokens {
    input: number;
    cacheRead: number;
    cacheWrite: number;
    output: number;
}

export interface AutoMode {
    chosenModel: string;
    /** The models the plan has: with more than one, the choice mattered */
    availableModels: string[];
}

export interface Trace {
    skillReads: SkillRead[];
    tokens: Tokens;
    /**
     * Every model the stream says answered the run, in the order it first names them; none when it doesn't say.
     * With a pin of "auto", the agent picks the model, and may pick more than one, such as for a subagent.
     */
    models: string[];
    /** Whether a model answered at all: for Copilot, at least one assistant.usage or assistant.message event */
    modelAnswered: boolean;
    /** The agent's version, when the stream records it, or '' */
    agentVersion: string;
    /** What the agent estimates the run cost, in US dollars, or `undefined` when its stream doesn't report a cost */
    costUsd: number | undefined;
    /** Whether the stream reports tokens; Kiro's doesn't, so its tokens stay 0 */
    tokensReported: boolean;
    /** The credits the session used, as Kiro reports them, or `undefined` for an agent that doesn't */
    credits: number | undefined;
    /** Copilot's premium requests, from its result record, or `undefined` for an agent that doesn't report them */
    premiumRequests: number | undefined;
    /** Copilot's total nano AIUs, as its last session.usage_checkpoint reports them, unconverted, or `undefined` */
    totalNanoAiu: number | undefined;
    /** What Copilot's auto mode chose, and the models it could choose from, when the pin is "auto" and the stream says */
    autoMode: AutoMode | undefined;
    /** How many tool calls completed, or succeeded */
    completedToolCalls: number;
    /** How many tool calls the agent made, whatever came of them: work that failed is work the agent did */
    attemptedToolCalls: number;
    /** The shell commands of the calls that completed, in order */
    shellCommands: string[];
    /** What the agent said at the end, after its last tool call, such as its report and suggestions, or '' */
    reply: string;
    /** Whether the stream's final line was cut off, as an agent stopped while it wrote leaves it, and left out */
    cutOff: boolean;
}

interface ToolCall {
    name: string;
    input: Record<string, unknown>;
    /** The call got a result, and the result isn't an error */
    succeeded: boolean;
}

// ---------------------------------------------------------------------------------------------------------------------
// Skill files: the files in the skill directories a parser is given, which skill-directories.ts recognises

function pathsOf(input: Record<string, unknown>): string[] {
    const paths: unknown[] = [ input.path, input.file_path, ...(Array.isArray(input.paths) ? input.paths : []) ];
    if (Array.isArray(input.operations)) {
        paths.push(...input.operations.map(operation => (operation as Record<string, unknown>)?.path));
    }
    return paths.filter((path): path is string => typeof path === 'string');
}

function skillReadsOf(call: ToolCall, tools: { read: string[], shell: string[], skill: string[] }, skills: SkillDirectories): SkillRead[] {
    if (! call.succeeded) {
        return [];
    }
    if (tools.skill.includes(call.name)) {
        const name = call.input.skill ?? call.input.name ?? call.input.command;
        return typeof name === 'string' ? [ { file: `${ name.replace(/^\//, '') }/SKILL.md`, via: 'skill-tool' } ] : [];
    }
    if (tools.read.includes(call.name)) {
        return pathsOf(call.input).flatMap(path => skills.fileIn(path) ?? []).map(file => ({ file, via: 'read' }));
    }
    if (tools.shell.includes(call.name) && typeof call.input.command === 'string') {
        return skills.filesReadBy(ShellCommand.parse(call.input.command), text(call.input.cwd)).map(file => ({ file, via: 'shell' }));
    }
    return [];
}

/**
 * The events of a stream, its lines that start with `{`, and whether its final line was cut off: one that doesn't
 * parse, without the newline that ends every event the agent wrote whole, as an agent stopped while it wrote leaves
 * it. That line is left out; any other event that doesn't parse stops the scoring, since the stream isn't what it says
 * the agent did. A line that doesn't start with `{`, such as a warning an agent's CLI printed, is no event.
 */
function eventsOf(stream: string): { events: Record<string, unknown>[], cutOff: boolean } {
    const lines = stream.split('\n');
    const events: Record<string, unknown>[] = [];
    let cutOff = false;
    for (const [ index, line ] of lines.entries()) {
        if (! line.trim().startsWith('{')) {
            continue;
        }
        try {
            events.push(JSON.parse(line) as Record<string, unknown>);
        }
        catch {
            if (index !== lines.length - 1) {
                throw new Error(`line ${ index + 1 } of the stream isn't JSON, and isn't its last, which only an agent stopped while it wrote cuts off`);
            }
            cutOff = true;
        }
    }
    return { events, cutOff };
}

const number = (value: unknown): number => typeof value === 'number' ? value : 0;
const text = (value: unknown): string => typeof value === 'string' ? value : '';

// ---------------------------------------------------------------------------------------------------------------------
// Kiro

// Kiro's stream-json is the Agent Client Protocol in JSONL: a runStarted with payloadSchema "acp", then sessionUpdate
// events, whose data.update is an ACP session update, then runFinished. A tool call is a tool_call, then tool_call_update
// events with the same toolCallId, each carrying the fields that changed: title, kind (read, execute, edit, search),
// rawInput and status. Loading a skill is a call whose rawInput.id is "skill::<name>".

type Update = Record<string, unknown>;

const KIRO_SKILL = /^skill::(.+)$/;

/** The SKILL.md a call loaded, from the context Kiro disclosed for it, e.g. `file:///…/.kiro/skills/<skill>/SKILL.md`. */
function disclosedSkillOf(update: Update, skills: SkillDirectories): string | undefined {
    const context = ((((update._meta ?? {}) as Update).kiro ?? {}) as Update).disclosedContext as Update | undefined;
    if (context?.type !== 'skill' || typeof context.uri !== 'string') {
        return undefined;
    }
    const path = context.uri.startsWith('file://') ? decodeURIComponent(new URL(context.uri).pathname) : context.uri;
    return skills.fileIn(path);
}

/**
 * The skill a load names in its rawInput: `{ id: 'skill::<name>' }`, as Kiro 3.3.0 wrote it in earlier runs, or
 * `{ name: '<name>' }`, as it wrote it in later ones. Only a rawInput that holds nothing but the name counts,
 * so another tool's `name` isn't taken for a skill.
 */
function namedSkillOf(input: Record<string, unknown>): string | undefined {
    const skill = KIRO_SKILL.exec(text(input.id))?.[1]
        ?? (Object.keys(input).length === 1 && typeof input.name === 'string' && input.name ? input.name : undefined);
    return skill && `${ skill }/SKILL.md`;
}

/**
 * The skill files a completed call read. A skill load counts once: by the SKILL.md Kiro disclosed for the call, the
 * primary signal, or else by the skill its rawInput names.
 */
function kiroSkillReads(call: Update, disclosed: string | undefined, skills: SkillDirectories): SkillRead[] {
    const input = (call.rawInput ?? {}) as Record<string, unknown>;
    const skill = disclosed ?? namedSkillOf(input);
    if (skill) {
        return [ { file: skill, via: 'skill-tool' } ];
    }
    if (call.kind === 'read') {
        return pathsOf(input).flatMap(path => skills.fileIn(path) ?? []).map(file => ({ file, via: 'read' as const }));
    }
    if (call.kind === 'execute' && typeof input.command === 'string') {
        return skills.filesReadBy(ShellCommand.parse(input.command), text(input.cwd)).map(file => ({ file, via: 'shell' as const }));
    }
    return [];
}

/** What Kiro did, from its stream-json, with its reads of the files in `skills` as its skill reads. */
export function parseKiroStream(stream: string, skills: SkillDirectories): Trace {
    const { events, cutOff } = eventsOf(stream);
    const data = (event: Record<string, unknown>) => (event.data ?? {}) as Record<string, unknown>;
    const updates = events.filter(event => event.type === 'sessionUpdate').map(event => (data(event).update ?? {}) as Update);
    const isAcp = events.some(event => event.type === 'runStarted' && data(event).payloadSchema === 'acp');
    if (! isAcp || updates.length === 0) {
        throw new Error(`the stream doesn't look like Kiro's ACP stream-json: it needs a runStarted with payloadSchema "acp", and session updates, and it has ${ isAcp ? 'no session updates' : 'no such runStarted' } among its ${ events.length } events`);
    }

    // each call's fields, as the last update that carried them left them, in the order the calls started
    const calls = new Map<string, Update>();
    for (const update of updates.filter(update => update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update')) {
        const id = text(update.toolCallId);
        calls.set(id, { ...calls.get(id), ...Object.fromEntries(Object.entries(update).filter(([ , value ]) => value !== undefined)) });
    }

    const models = updates
        .filter(update => update.sessionUpdate === 'config_option_update')
        .map(update => ((update.configOptions ?? []) as Update[]).find(option => option.id === 'model')?.currentValue)
        .filter((model): model is string => typeof model === 'string');

    const usage = updates
        .map(update => ((update._meta as Update | undefined)?.kiro ?? {}) as Update)
        .filter(meta => meta.kind === 'session_usage')
        .map(meta => ((meta.credits ?? []) as Update[])[0]?.usage)
        .filter((credits): credits is number => typeof credits === 'number');

    // the SKILL.md each call loaded, from whichever of its updates disclosed it; an approval that's only pending doesn't count
    const disclosures = new Map<string, string>();
    for (const update of updates.filter(update => update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update')) {
        const skill = disclosedSkillOf(update, skills);
        if (skill) {
            disclosures.set(text(update.toolCallId), skill);
        }
    }

    const completed = [ ...calls.values() ].filter(call => call.status === 'completed');

    // the message the agent streamed in chunks after its last tool call
    const lastCall = updates.findLastIndex(update => update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update');
    const reply = updates.slice(lastCall + 1)
        .filter(update => update.sessionUpdate === 'agent_message_chunk')
        .map(update => text(((update.content ?? {}) as Update).text))
        .join('')
        .trim();

    return {
        reply,
        skillReads: completed.flatMap(call => kiroSkillReads(call, disclosures.get(text(call.toolCallId)), skills)),
        tokens: { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 },
        tokensReported: false,
        credits: usage.at(-1),
        premiumRequests: undefined,
        totalNanoAiu: undefined,
        autoMode: undefined,
        completedToolCalls: completed.length,
        attemptedToolCalls: calls.size,
        shellCommands: completed
            .filter(call => call.kind === 'execute')
            .map(call => text(((call.rawInput ?? {}) as Record<string, unknown>).command))
            .filter(Boolean),
        models: models.length > 0 ? [ models.at(-1)! ] : [],
        // Kiro's stream names the model it answers with in a configuration update, and has no other sign of an answer
        modelAnswered: models.length > 0,
        agentVersion: '',
        costUsd: undefined,
        cutOff,
    };
}

// ---------------------------------------------------------------------------------------------------------------------
// What the agents' sandboxes refused their shell commands

/**
 * Whether a line says the sandbox refused a path outside the run's working copy, `workingCopy`, as each of its
 * spellings has it: "operation not permitted", in any case, and an absolute path outside it, as npm, git and node say
 * it. A refusal inside the working copy, such as of a file the agent was to leave alone, is the run's own business
 */
const isDenialOutside = (line: string, workingCopy: readonly string[]) => /operation not permitted/i.test(line)
    && pathsIn(withoutWorkingCopy(line, workingCopy)).length > 0;

/**
 * `line` with the paths in the working copy, as each of its spellings has it, put out of reach of pathsIn, so that a
 * space in the working copy's path doesn't make the rest of a path in it look like another
 */
const withoutWorkingCopy = (line: string, workingCopy: readonly string[]) => [ ...workingCopy ]
    .sort((one, other) => other.length - one.length)
    .reduce((rest, directory) => rest.replaceAll(new RegExp(`${ escaped(directory.replace(/\/+$/, '')) }(?=$|[/\\s'"\`:,)])`, 'g'), 'WORKING-COPY'), line);

/** Whether a line says the sandbox refused paths that are all in the working copy, naming at least one */
const isDenialInside = (line: string, workingCopy: readonly string[]) => /operation not permitted/i.test(line)
    && pathsIn(line).length > 0 && ! isDenialOutside(line, workingCopy);

/**
 * The refusals that keep nothing from running: zsh's of the lower priority it gives a background job, with nice(5),
 * which the sandbox doesn't let it set, though the job starts all the same, and a kill, renice or ulimit of what the
 * sandbox doesn't let a command change, such as the harness's own server, which the command after it doesn't need
 */
const HARMLESS = [
    /\bnice\(5\) failed: operation not permitted/i,
    /\bkill -?\d+ failed: operation not permitted/i,
    /\bkill: \(?-?\d+\)?(?: -)?:? operation not permitted/i,
    /\bsetpriority: operation not permitted/i,
    /\bulimit: [^:]*: cannot modify limit: operation not permitted/i,
];

/**
 * Whether a line says the sandbox refused something that isn't only the run's own business: "operation not permitted",
 * in any case, whatever the order of the reason and what was refused, as zsh's `operation not permitted: /tmp/mock.js`
 * and ls's `/Users/user/Library: Operation not permitted` have them, with a path or without, as zsh's of a
 * here-document has it, but not one whose paths are all in the working copy, nor a harmless one
 */
const isRefusal = (line: string, workingCopy: readonly string[]) => /operation not permitted/i.test(line)
    && ! isDenialInside(line, workingCopy) && ! HARMLESS.some(harmless => harmless.test(line));

/** Whether a line is one of the sandbox's refusals that keep an agent from working, whatever its agent */
const isDenial = (line: string, workingCopy: readonly string[]) => isSpawnFailure(line) || isRefusal(line, workingCopy);

/** The events of a stream, skipping lines that don't parse, such as one cut off at the end */
function parsedLines(stream: string): Record<string, unknown>[] {
    return stream.split('\n').filter(line => line.trim().startsWith('{')).flatMap(line => {
        try {
            const event: unknown = JSON.parse(line);
            return typeof event === 'object' && event !== null ? [ event as Record<string, unknown> ] : [];
        }
        catch {
            return [];
        }
    });
}

/** Every string in `value`, at any depth */
function stringsIn(value: unknown): string[] {
    if (typeof value === 'string') {
        return [ value ];
    }
    if (Array.isArray(value)) {
        return value.flatMap(stringsIn);
    }
    return typeof value === 'object' && value !== null ? Object.values(value).flatMap(stringsIn) : [];
}

/** `line` without the terminal's escape sequences, control characters or direction marks, and trimmed */
function cleaned(line: string): string {
    return line
        // a terminal's commands that are ended, such as a title or a link, then its colours and cursor moves, then
        // any other escape, the start of a command that isn't ended included
        .replaceAll(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g, '')
        .replaceAll(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '')
        .replaceAll(/\u001b[@-_]?/g, '')
        // control characters, the line and paragraph separators, the soft hyphen, the marks, embeddings, overrides and
        // isolates that change the direction of text, the zero-width spaces and joiners, the invisible operators, the
        // byte order mark and the tag characters
        .replaceAll(/[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff\u{e0000}-\u{e007f}]/gu, '')
        .trim();
}

/** The lines of `outputs`, cleaned, but empty ones */
const cleanedLines = (outputs: string[]) => outputs.flatMap(output => output.split('\n')).map(cleaned).filter(line => line !== '');

/** The lines of `outputs` that are refusals of the sandbox, once each, in order, whole, which SandboxDenial cuts short to say */
function denialsIn(outputs: string[], workingCopy: readonly string[]): string[] {
    return [ ...new Set(cleanedLines(outputs).filter(line => isDenial(line, workingCopy))) ];
}

/** `denials` once each, by their command and line, in order */
const distinct = (denials: SandboxDenial[]) => [ ...new Map(denials.map(denial => [ `${ denial.command }\n${ denial.line }`, denial ])).values() ];

/** Kiro's shell calls, its calls of kind "execute", each by its updates, in the order they started, skipping lines that don't parse */
function kiroCallsOf(stream: string): Update[][] {
    const calls = new Map<string, Update[]>();
    for (const event of parsedLines(stream).filter(event => event.type === 'sessionUpdate')) {
        const update = (((event.data ?? {}) as Update).update ?? {}) as Update;
        if (update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update') {
            calls.set(text(update.toolCallId), [ ...calls.get(text(update.toolCallId)) ?? [], update ]);
        }
    }
    return [ ...calls.values() ].filter(updates => updates.some(update => update.kind === 'execute'));
}

/** The command of a Kiro shell call, as its last update with one has it */
const kiroCommandOf = (updates: Update[]) => text(updates.map(update => ((update.rawInput ?? {}) as Record<string, unknown>).command).findLast(command => typeof command === 'string'));

/** A shell call an agent made: its command, as it wrote it, and the lines it printed, cleaned */
export interface ShellCall {
    readonly command: string;
    readonly output: readonly string[];
}

/** The shell calls Kiro made, run or not, in order */
export function kiroShellCalls(stream: string): ShellCall[] {
    return kiroCallsOf(stream)
        .map(updates => ({ command: kiroCommandOf(updates), output: cleanedLines(updates.flatMap(update => stringsIn([ update.content, update.rawOutput ]))) }))
        .filter(({ command }) => command !== '');
}

/** The shell calls Copilot made, run or not, in order */
export function copilotShellCalls(stream: string): ShellCall[] {
    const events = parsedLines(stream);
    const data = (event: Record<string, unknown>) => (event.data ?? {}) as Record<string, unknown>;
    const outputs = new Map(events
        .filter(event => event.type === 'tool.execution_complete')
        .map(event => [ text(data(event).toolCallId), cleanedLines(copilotOutputOf(data(event))) ]));
    return events
        .filter(event => event.type === 'tool.execution_start' && COPILOT_TOOLS.shell.includes(text(data(event).toolName)))
        .map(event => ({ command: text(((data(event).arguments ?? {}) as Record<string, unknown>).command), output: outputs.get(text(data(event).toolCallId)) ?? [] }))
        .filter(({ command }) => command !== '');
}

/** What a Copilot command printed, a result's text or its content, and its error, not the result's structuredContent, such as its shellId */
function copilotOutputOf(completed: Record<string, unknown>): string[] {
    const result = completed.result;
    const printed = typeof result === 'string' ? [ result ] : [ ((result ?? {}) as Record<string, unknown>).content, ((result ?? {}) as Record<string, unknown>).detailedContent ];
    return stringsIn([ ...printed, completed.error ]);
}

/** What Kiro's sandbox refused its shell commands, its calls of kind "execute", by what their content and raw output say */
export function kiroSandboxDenials(stream: string, workingCopy: readonly string[]): SandboxDenial[] {
    return distinct(kiroCallsOf(stream).flatMap(updates =>
        denialsIn(updates.flatMap(update => stringsIn([ update.content, update.rawOutput ])), workingCopy).map(line => SandboxDenial.of(kiroCommandOf(updates), line))));
}

/**
 * What Copilot's sandbox refused its shell commands, in the order of the commands: what their results and errors say,
 * as for Kiro, and for each command whose telemetry's shell_error_category is "sandbox_denied", but whose output says
 * nothing of the kind, the last line it printed that says an operation wasn't permitted, or else the command itself,
 * never what it printed last. A command whose every line that says an operation wasn't permitted names only paths in
 * the working copy isn't one, nor one of the tests whose network access the sandbox blocked, as Copilot's note says,
 * which sent them elsewhere, while any other such command is named by the note
 */
export function copilotSandboxDenials(stream: string, workingCopy: readonly string[]): SandboxDenial[] {
    const events = parsedLines(stream);
    const data = (event: Record<string, unknown>) => (event.data ?? {}) as Record<string, unknown>;
    const commands = new Map(events
        .filter(event => event.type === 'tool.execution_start' && COPILOT_TOOLS.shell.includes(text(data(event).toolName)))
        .map(event => [ text(data(event).toolCallId), text(((data(event).arguments ?? {}) as Record<string, unknown>).command) ]));
    const outputOf = (event: Record<string, unknown>) => copilotOutputOf(data(event));
    const denials = events
        .filter(event => event.type === 'tool.execution_complete' && commands.has(text(data(event).toolCallId)))
        .flatMap(event => {
            const command = commands.get(text(data(event).toolCallId))!;
            const found = denialsIn(outputOf(event), workingCopy).map(line => SandboxDenial.of(command, line));
            const properties = ((data(event).toolTelemetry ?? {}) as Record<string, unknown>).properties as Record<string, unknown> | undefined;
            const printed = cleanedLines(outputOf(event));
            if (found.length > 0 || properties?.shell_error_category !== 'sandbox_denied') {
                return found;
            }
            // a call of the tests whose network access the sandbox blocked sent them elsewhere, as hostsBlockedBy says;
            // any other is named by Copilot's note, since it names no host
            const note = printed.find(line => COPILOT_NETWORK_BLOCK.test(line));
            if (note !== undefined) {
                return runsTheTests(command) ? [] : [ SandboxDenial.of(command, note) ];
            }
            // refusals that are all in the working copy are the run's own business; otherwise, the last of the others,
            // or else the command, but never what it printed last, which may be anything, such as a report's rule
            const refusals = printed.filter(line => ! /^<.*>$/.test(line) && /operation not permitted/i.test(line));
            const outside = refusals.filter(line => ! isDenialInside(line, workingCopy));
            if (refusals.length > 0 && outside.length === 0) {
                return [];
            }
            return [ SandboxDenial.of(command, outside.at(-1) ?? cleaned(`Copilot's sandbox denied ${ command }`)) ];
        });
    return distinct(denials);
}

// ---------------------------------------------------------------------------------------------------------------------
// GitHub Copilot CLI

const COPILOT_TOOLS = {
    read: [ 'view' ],
    shell: [ 'bash', 'powershell' ],
    skill: [ 'skill' ],
};

// how Copilot's shell tools end their result, e.g. "<shellId: 2 completed with exit code 128>"
const COPILOT_EXIT_CODE = /<shellId: \d+ completed with exit code (\d+)>/;

// what Copilot's view tool answers, with success: true, when the file is too big to show, e.g. "File too large to read at once (25.1 KB). Consider ..."
const COPILOT_FILE_TOO_LARGE = /^File too large to read at once/;

/**
 * A completed call that succeeded, and, for a shell command, exited with 0. A view that only says the file is too
 * large shows the agent none of it, so it didn't succeed either. Copilot reports `success: true` for a
 * command that ran, whatever it exited with; the exit code is in `shellExecution.exitCode`, and ends the result's text.
 */
function isCopilotSuccess(complete: Record<string, unknown>, toolName: string): boolean {
    const content = text((complete.result as Record<string, unknown> | undefined)?.content);
    if (COPILOT_TOOLS.read.includes(toolName) && COPILOT_FILE_TOO_LARGE.test(content)) {
        return false;
    }
    const reported = (complete.shellExecution as Record<string, unknown> | undefined)?.exitCode;
    const exitCode = typeof reported === 'number' ? reported : Number(COPILOT_EXIT_CODE.exec(content)?.[1] ?? 0);
    return complete.success === true && exitCode === 0;
}

/**
 * What Copilot did, from its JSONL, with its reads of the files in `skills` as its skill reads. A stream without its
 * final result record ended early, which only a timeout explains: with `timedOut`, it's scored as far as it goes;
 * without, it stops the scoring.
 */
export function parseCopilotStream(stream: string, { timedOut = false, skills }: { timedOut?: boolean, skills: SkillDirectories }): Trace {
    const { events, cutOff } = eventsOf(stream);
    const data = (event: Record<string, unknown>) => (event.data ?? {}) as Record<string, unknown>;
    if (! events.some(event => [ 'session.start', 'tool.execution_start', 'assistant.message' ].includes(text(event.type)))) {
        throw new Error(`the stream doesn't look like Copilot's JSONL: none of its ${ events.length } events is a session.start, tool.execution_start or assistant.message`);
    }
    if (! timedOut && ! events.some(event => event.type === 'result')) {
        throw new Error('the Copilot stream has no result record, so the run ended before it finished');
    }
    // a session.error, such as a model that isn't available, ends the session with a result record too
    const errors = events.filter(event => event.type === 'session.error').map(event => text(data(event).message) || 'no message');
    if (errors.length > 0) {
        throw new Error(`the Copilot session failed: ${ errors.join('; ') }`);
    }

    const start = events.find(event => event.type === 'session.start');
    const result = events.find(event => event.type === 'result');
    const toolNames = new Map(events
        .filter(event => event.type === 'tool.execution_start')
        .map(event => [ text(data(event).toolCallId), text(data(event).toolName) ]));
    const completed = new Map(events
        .filter(event => event.type === 'tool.execution_complete')
        .map(event => [ text(data(event).toolCallId), isCopilotSuccess(data(event), toolNames.get(text(data(event).toolCallId)) ?? '') ]));
    const calls: ToolCall[] = events
        .filter(event => event.type === 'tool.execution_start')
        .map(event => ({
            name: text(data(event).toolName),
            input: (data(event).arguments ?? {}) as Record<string, unknown>,
            succeeded: completed.get(text(data(event).toolCallId)) === true,
        }));
    const usage = events.filter(event => event.type === 'assistant.usage').map(data);
    // the Copilot SDK documents assistant.usage's `model` as the one that served the API call, but 1.0.114 sends no usage
    // events. session.start's selectedModel is only the one the harness asked for, which, with "auto", says nothing
    // about the one that answered
    // Copilot 1.0.114 sends none, and names the model in each model.call_start instead; usage events are the fallback
    const distinct = (names: string[]) => [ ...new Set(names.filter(Boolean)) ];
    const called = distinct(events.filter(event => event.type === 'model.call_start').map(event => text(data(event).model)));
    const models = called.length > 0 ? called : distinct(usage.map(call => text(call.model)));
    const resolved = events.find(event => event.type === 'session.auto_mode_resolved');
    const checkpoint = events.findLast(event => event.type === 'session.usage_checkpoint');
    // what the agent said after its last tool call, as for Kiro: a progress message before it isn't the final reply
    const lastCall = events.findLastIndex(event => event.type === 'tool.execution_start' || event.type === 'tool.execution_complete');
    const messages = events.slice(lastCall + 1)
        .filter(event => event.type === 'assistant.message').map(event => text(data(event).content).trim()).filter(Boolean);

    return {
        reply: messages.at(-1) ?? '',
        skillReads: calls.flatMap(call => skillReadsOf(call, COPILOT_TOOLS, skills)),
        tokens: {
            input: usage.reduce((total, call) => total + number(call.inputTokens), 0),
            cacheRead: usage.reduce((total, call) => total + number(call.cacheReadTokens), 0),
            cacheWrite: usage.reduce((total, call) => total + number(call.cacheWriteTokens), 0),
            output: usage.reduce((total, call) => total + number(call.outputTokens), 0),
        },
        tokensReported: usage.length > 0,
        credits: undefined,
        premiumRequests: typeof ((result?.usage ?? {}) as Record<string, unknown>).premiumRequests === 'number'
            ? ((result!.usage as Record<string, unknown>).premiumRequests as number) : undefined,
        completedToolCalls: calls.filter(call => call.succeeded).length,
        attemptedToolCalls: calls.length,
        shellCommands: calls
            .filter(call => call.succeeded && COPILOT_TOOLS.shell.includes(call.name) && typeof call.input.command === 'string')
            .map(call => call.input.command as string),
        models,
        modelAnswered: events.some(event => [ 'assistant.usage', 'assistant.message' ].includes(text(event.type))),
        agentVersion: text(start && data(start).copilotVersion),
        totalNanoAiu: typeof (checkpoint && data(checkpoint).totalNanoAiu) === 'number' ? data(checkpoint!).totalNanoAiu as number : undefined,
        autoMode: resolved && {
            chosenModel: text(data(resolved).chosenModel),
            availableModels: Array.isArray(data(resolved).availableModels) ? (data(resolved).availableModels as unknown[]).filter((model): model is string => typeof model === 'string') : [],
        },
        // the result record reports premium requests, not a cost
        costUsd: undefined,
        cutOff,
    };
}

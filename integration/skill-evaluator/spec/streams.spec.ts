import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { adapterOf } from '../src/agents/index.ts';
import { harnessSkillDirectories } from '../src/harness-skills.ts';
import { parseCopilotStream, parseKiroStream } from '../src/streams.ts';

const skills = harnessSkillDirectories();
const fixture = (name: string) => readFileSync(join(import.meta.dirname, 'fixtures', name), 'utf8');

describe('streams', () => {

    describe('parseKiroStream', () => {

        describe('when the agent reads skill files after cd-ing into their directory', () => {
            const reads = (name: string) => parseKiroStream(fixture(name), skills).skillReads.map(read => `${ read.file } (${ read.via })`);

            it('counts the files read relative to the directory, alongside those read by their whole path', () => {
                expect(reads('kiro-v3.reads-relative-to-cd.jsonl')).toEqual([
                    'serenity-js-screenplay/references/changing-existing-code.md (shell)',
                    'serenity-js-screenplay/references/tasks.md (shell)',
                    'serenity-js-screenplay/references/changing-existing-code.md (shell)',
                    'serenity-js-screenplay/references/questions.md (shell)',
                ]);
            });

            it('counts every file of each reading command, after an absolute cd', () => {
                expect(reads('kiro-v3.reads-after-absolute-cd.jsonl')).toEqual([
                    'serenity-js-screenplay/references/changing-existing-code.md (shell)',
                    'serenity-js-screenplay/references/interactions-and-abilities.md (shell)',
                    'serenity-js-screenplay/references/tasks.md (shell)',
                    'serenity-js-screenplay/references/interactions-and-abilities.md (shell)',
                    'serenity-js-screenplay/references/changing-existing-code.md (shell)',
                    'serenity-js-screenplay/references/tasks.md (shell)',
                    'serenity-js-screenplay/references/questions.md (shell)',
                ]);
            });
        });
        // recorded streams of a run with skills and of one without, trimmed
        const withSkills = parseKiroStream(fixture('kiro-v3.with-skills.jsonl'), skills);
        const none = parseKiroStream(fixture('kiro-v3.without-skills.jsonl'), skills);

        it('records the skills the agent loaded, and the supporting files it read', () => {
            expect(withSkills.skillReads).toEqual([
                { file: 'serenity-js-writing-tests/SKILL.md', via: 'skill-tool' },
                { file: 'serenity-js-screenplay/SKILL.md', via: 'skill-tool' },
                { file: 'serenity-js-screenplay/questions.md', via: 'read' },
            ]);
        });

        it('counts the tool calls that completed, and lists the shell commands among them', () => {
            expect(withSkills.completedToolCalls).toBe(11);
            expect(withSkills.attemptedToolCalls).toBe(11);
            expect(withSkills.shellCommands).toEqual([
                expect.stringMatching(/^npx mocha spec\/frankfurter_api\.spec\.ts/),
                expect.stringMatching(/^npx eslint spec\/frankfurter_api\.spec\.ts/),
            ]);
            expect(withSkills.premiumRequests).toBeUndefined();
        });

        it('records no skill reads for a run without skills, though it read other files', () => {
            expect(none.skillReads).toEqual([]);
        });

        it('records the model from the last configuration update, rather than the "auto" Kiro starts with', () => {
            expect(withSkills.models).toEqual([ 'claude-sonnet-5.5' ]);
            expect(none.models).toEqual([ 'claude-sonnet-5.5' ]);
        });

        it('records the credits the session used, and no tokens, which Kiro reports none of', () => {
            expect(withSkills.credits).toBeCloseTo(1.0746, 4);
            expect(withSkills.tokensReported).toBe(false);
            expect(withSkills.tokens).toEqual({ input: 0, cacheRead: 0, cacheWrite: 0, output: 0 });
            expect(withSkills.costUsd).toBeUndefined();
        });

        const acp = (...updates: Array<Record<string, unknown>>) => [
            { type: 'runStarted', data: { payloadSchema: 'acp', acpProtocolVersion: 1, engine: 'v3' } },
            ...updates.map(update => ({ type: 'sessionUpdate', data: { sessionId: 's', update } })),
            { type: 'runFinished', data: { sessionId: 's', status: 'success' } },
        ].map(event => JSON.stringify(event)).join('\n');
        const call = (id: string, fields: Record<string, unknown>, ...statuses: string[]) => [
            { sessionUpdate: 'tool_call', toolCallId: id, ...fields },
            ...statuses.map(status => ({ sessionUpdate: 'tool_call_update', toolCallId: id, status })),
        ];

        it.each([
            [ 'a skill load that failed',    call('t1', { title: 'Load skill', rawInput: { id: 'skill::serenity-js-writing-tasks' } }, 'in_progress', 'failed') ],
            [ 'a read that never completed', call('t1', { kind: 'read', rawInput: { path: '/r/.kiro/skills/serenity-js-writing-tasks/SKILL.md' } }, 'in_progress') ],
            [ 'a listing of a skill file',   call('t1', { kind: 'execute', rawInput: { command: 'ls .kiro/skills/serenity-js-writing-tasks/SKILL.md' } }, 'completed') ],
        ])("doesn't count %s as a read", (_, updates) => {
            expect(parseKiroStream(acp(...updates), skills).skillReads).toEqual([]);
        });

        it('counts a tool call that failed as attempted, though not as completed', () => {
            const trace = parseKiroStream(acp(
                ...call('t1', { kind: 'execute', rawInput: { command: 'npm test' } }, 'in_progress', 'failed'),
                ...call('t2', { kind: 'execute', rawInput: { command: 'npx tsc' } }, 'in_progress', 'completed'),
            ), skills);

            expect(trace.completedToolCalls).toBe(1);
            expect(trace.attemptedToolCalls).toBe(2);
        });

        describe('skill loads', () => {

            // a run of Kiro 3.3.0 whose skill load's rawInput was { name } rather than { id: 'skill::…' }, trimmed
            const byName = parseKiroStream(fixture('kiro-v3.skill-load-by-name.jsonl'), skills);

            const disclosed = (skill: string) => ({ _meta: { kiro: { toolId: 'disclose_context', disclosedContext: { type: 'skill', displayName: skill, uri: `file:///r/.kiro/skills/${ skill }/SKILL.md` } } } });
            const completedLoad = (id: string, rawInput: Record<string, unknown>, extra: Record<string, unknown> = {}) => [
                { sessionUpdate: 'tool_call', toolCallId: id, title: 'Load skill', rawInput },
                { sessionUpdate: 'tool_call_update', toolCallId: id, status: 'completed', title: 'Loaded skill', rawInput, ...extra },
            ];

            it("counts the run's load of serenity-js-writing-tests, whose rawInput only names it, and its read of tasks.md", () => {
                expect(byName.skillReads).toEqual([
                    { file: 'serenity-js-writing-tests/SKILL.md', via: 'skill-tool' },
                    { file: 'serenity-js-screenplay/tasks.md', via: 'read' },
                ]);
            });

            it("counts a load from the call's disclosed context, which names the skill's SKILL.md, whatever its rawInput says", () => {
                expect(parseKiroStream(acp(...completedLoad('t1', {}, disclosed('serenity-js-writing-tasks'))), skills).skillReads)
                    .toEqual([ { file: 'serenity-js-writing-tasks/SKILL.md', via: 'skill-tool' } ]);
            });

            it.each([
                [ 'an id',  { id: 'skill::serenity-js-writing-tasks' } ],
                [ 'a name', { name: 'serenity-js-writing-tasks' } ],
            ])('counts a completed load whose rawInput gives the skill as %s, when the call discloses no context', (_, rawInput) => {
                expect(parseKiroStream(acp(...completedLoad('t1', rawInput)), skills).skillReads)
                    .toEqual([ { file: 'serenity-js-writing-tasks/SKILL.md', via: 'skill-tool' } ]);
            });

            it('counts a load once, though both its disclosed context and its rawInput name the skill', () => {
                expect(parseKiroStream(acp(...completedLoad('t1', { name: 'serenity-js-writing-tasks' }, disclosed('serenity-js-writing-tasks'))), skills).skillReads)
                    .toEqual([ { file: 'serenity-js-writing-tasks/SKILL.md', via: 'skill-tool' } ]);
            });

            it("doesn't count a load that was only asked for, whose call never completed", () => {
                const asked = [
                    { sessionUpdate: 'tool_call', toolCallId: 't1', title: 'Load skill', rawInput: { name: 'serenity-js-writing-tasks' } },
                    { sessionUpdate: 'session_info_update', _meta: { kiro: { pendingInteraction: { toolCallId: 't1', _meta: disclosed('serenity-js-writing-tasks')._meta } } } },
                ];

                expect(parseKiroStream(acp(...asked), skills).skillReads).toEqual([]);
            });

            it("doesn't take a name in the rawInput of another tool for a skill", () => {
                expect(parseKiroStream(acp(...completedLoad('t1', { name: 'serenity-js-writing-tasks', path: 'spec/x.spec.ts' })), skills).skillReads).toEqual([]);
            });
        });

        it("counts a call only by its last status, and a shell command that prints a skill's file", () => {
            const updates = [
                ...call('t1', { kind: 'execute', rawInput: { command: 'cat .kiro/skills/serenity-js-writing-tasks/SKILL.md' } }, 'in_progress', 'completed'),
                ...call('t2', { kind: 'read', rawInput: { path: '/r/.kiro/skills/serenity-js-writing-questions/SKILL.md' } }, 'completed', 'failed'),
            ];

            expect(parseKiroStream(acp(...updates), skills).skillReads).toEqual([ { file: 'serenity-js-writing-tasks/SKILL.md', via: 'shell' } ]);
        });

        it('refuses an AG-UI stream, though it has runStarted and runFinished, rather than scoring it as a run that read nothing', () => {
            const agui = [
                { type: 'runStarted', thread_id: 't', run_id: 'r' },
                { type: 'ToolCallStart', tool_call_id: 't1', tool_call_name: 'read_file' },
                { type: 'runFinished', run_id: 'r' },
            ].map(event => JSON.stringify(event)).join('\n');

            expect(() => parseKiroStream(agui, skills)).toThrow(/doesn't look like Kiro's ACP stream/);
        });

        it('refuses a stream that starts as ACP but has no session updates', () => {
            const empty = [ { type: 'runStarted', data: { payloadSchema: 'acp' } }, { type: 'runFinished', data: {} } ].map(event => JSON.stringify(event)).join('\n');

            expect(() => parseKiroStream(empty, skills)).toThrow(/doesn't look like Kiro's ACP stream/);
        });

        it("refuses Copilot's stream", () => {
            expect(() => parseKiroStream(fixture('copilot-cli.synthetic.jsonl'), skills)).toThrow(/doesn't look like Kiro's ACP stream/);
        });
    });

    describe('parseCopilotStream', () => {
        const trace = parseCopilotStream(fixture('copilot-cli.synthetic.jsonl'), { skills });

        it("records the skills the agent invoked, and the skill files it read and printed, including a subagent's, when the call succeeded", () => {
            expect(trace.skillReads).toEqual([
                { file: 'serenity-js-writing-tests/SKILL.md',      via: 'skill-tool' },
                { file: 'serenity-js-screenplay/references/tasks.md',         via: 'read' },
                { file: 'serenity-js-screenplay/references/questions.md',     via: 'shell' },
                { file: 'serenity-js-screenplay/SKILL.md',         via: 'read' },
            ]);
        });

        it('adds up the tokens of the usage events, when the stream has them', () => {
            expect(trace.tokens).toEqual({ input: 15_000, cacheRead: 75_000, cacheWrite: 2_500, output: 1_300 });
        });

        it('counts the tool calls that succeeded, lists the shell commands among them, and records the premium requests', () => {
            expect(trace.completedToolCalls).toBe(8);
            expect(trace.shellCommands).toEqual([ 'cat .agents/skills/serenity-js-screenplay/references/questions.md', 'ls .agents/skills/serenity-js-screenplay/references', 'npm test' ]);
            expect(trace.premiumRequests).toBe(1);
        });

        it('records the version of Copilot from the start of the session', () => {
            expect(trace.agentVersion).toBe('1.0.91');
        });

        // with a pin of "auto", Copilot picks the model, and session.start's selectedModel is only what the harness asked for
        it("records every model the usage events name, in the order they first appear, and not session.start's selectedModel", () => {
            expect(trace.models).toEqual([ 'claude-opus-5.5', 'gpt-5.4' ]);
        });

        it('records that a model answered, from a usage event or an assistant message', () => {
            expect(trace.modelAnswered).toBe(true);
            expect(parseCopilotStream(copilotStream('view', { path: 'x' }, { success: true }), { skills }).modelAnswered).toBe(false);
            expect(parseCopilotStream([
                { type: 'session.start', data: { selectedModel: 'auto' } },
                { type: 'assistant.message', data: { messageId: 'm1', content: 'Done.' } },
                { type: 'result', exitCode: 0, usage: { premiumRequests: 1 } },
            ].map(event => JSON.stringify(event)).join('\n'), { skills })).toMatchObject({ modelAnswered: true, models: [] });
        });

        it('names the models of model.call_start when the stream has no usage events, and prefers them to the usage events when it has both', () => {
            const events = (...more: object[]) => [
                { type: 'session.start', data: { selectedModel: 'auto' } },
                { type: 'model.call_start', data: { turnId: '0', model: 'gpt-6-luna' } },
                { type: 'model.call_start', data: { turnId: '1', model: 'gpt-6-luna' } },
                { type: 'model.call_start', data: { turnId: '2', model: 'claude-sonnet-5.5' } },
                { type: 'assistant.message', data: { messageId: 'm1', content: 'Done.' } },
                ...more,
                { type: 'result', exitCode: 0, usage: { premiumRequests: 1 } },
            ].map(event => JSON.stringify(event)).join('\n');

            expect(parseCopilotStream(events(), { skills }).models).toEqual([ 'gpt-6-luna', 'claude-sonnet-5.5' ]);
            expect(parseCopilotStream(events({ type: 'assistant.usage', data: { model: 'gpt-5.4' } }), { skills }).models).toEqual([ 'gpt-6-luna', 'claude-sonnet-5.5' ]);
        });

        describe('when the stream is a recorded one with tool calls, from Copilot 1.0.114 with a pin of "auto"', () => {
            const recorded = parseCopilotStream(fixture('copilot-cli.auto-mode.jsonl'), { skills });

            it('names the model from model.call_start, since the stream has no assistant.usage events', () => {
                expect(recorded.models).toEqual([ 'gpt-6-luna' ]);
                expect(recorded.modelAnswered).toBe(true);
            });

            it("records what Copilot's auto mode chose, and the models it could choose from", () => {
                expect(recorded.autoMode).toEqual({ chosenModel: 'gpt-6-luna', availableModels: [ 'gpt-6-luna' ] });
                expect(trace.autoMode).toBeUndefined();
            });

            it("reports no tokens, and keeps the usage checkpoint's nano AIUs next to the premium requests, as they are", () => {
                expect(recorded.tokensReported).toBe(false);
                expect(recorded.tokens).toEqual({ input: 0, cacheRead: 0, cacheWrite: 0, output: 0 });
                expect(recorded.totalNanoAiu).toBe(523_059_500);
                expect(recorded.premiumRequests).toBe(1);
                expect(trace.totalNanoAiu).toBeUndefined();
            });

            it('counts the calls that succeeded, not the git status that exited with 128 though Copilot said success: true', () => {
                expect(recorded.completedToolCalls).toBe(12);
                expect(recorded.shellCommands).toEqual([
                    'cat .mocharc.yml',
                    "curl --fail --silent --show-error 'http://127.0.0.1:4170/v4?expr=1%20%2B%201'",
                    'npm test',
                    'npx eslint --config .eslintrc.js spec/math-js_api.spec.ts',
                ]);
            });

            it('finds the skill load, and the read of tasks.md with view_range, which the run made after its first view failed', () => {
                expect(recorded.skillReads).toEqual([
                    { file: 'serenity-js-writing-tests/SKILL.md', via: 'skill-tool' },
                    { file: 'serenity-js-screenplay/tasks.md', via: 'read' },
                ]);
            });

            describe("the run's first view of tasks.md, which Copilot answered with \"File too large to read at once\", and success: true", () => {
                const events = fixture('copilot-cli.auto-mode.jsonl').trim().split('\n').map(line => JSON.parse(line) as { type: string, data?: Record<string, unknown> });
                const first = events.find(event => event.type === 'tool.execution_start' && event.data?.toolName === 'view'
                    && String(event.data.arguments && (event.data.arguments as Record<string, unknown>).path).endsWith('serenity-js-screenplay/tasks.md'))!;
                const callId = first.data!.toolCallId;
                const justThatCall = parseCopilotStream([
                    ...events.filter(event => [ 'session.start', 'result' ].includes(event.type)),
                    ...events.filter(event => event.data?.toolCallId === callId),
                ].map(event => JSON.stringify(event)).join('\n'), { skills });

                it('is the call the recorded stream has, with no view_range', () => {
                    expect((first.data!.arguments as Record<string, unknown>).view_range).toBeUndefined();
                    expect(events.find(event => event.type === 'tool.execution_complete' && event.data?.toolCallId === callId)?.data)
                        .toMatchObject({ success: true, result: { content: expect.stringMatching(/^File too large to read at once \(25\.1 KB\)/) } });
                });

                it("isn't a skill read, because the agent saw none of the file", () => {
                    expect(justThatCall.skillReads).toEqual([]);
                });

                it("isn't a completed tool call, though the agent attempted it", () => {
                    expect(justThatCall.completedToolCalls).toBe(0);
                    expect(justThatCall.attemptedToolCalls).toBe(1);
                });
            });

            it("takes the agent's last message as its reply", () => {
                expect(recorded.reply).toMatch(/^Added a Screenplay task and scenario/);
            });
        });

        describe('when the session failed', () => {
            const failed = fixture('copilot-cli.model-not-available.jsonl');

            it("refuses a stream with a session.error, and reports the error's message, even though it ends with a result record", () => {
                expect(() => parseCopilotStream(failed, { skills })).toThrow('Model "claude-sonnet-5.5" is not available.');
                expect(() => parseCopilotStream(failed, { skills })).toThrow(/the Copilot session failed/);
            });

            it('refuses it after a timeout too', () => {
                expect(() => parseCopilotStream(failed, { timedOut: true, skills })).toThrow(/is not available/);
            });
        });

        const copilotStream = (name: string, args: Record<string, unknown>, complete: Record<string, unknown> | undefined) => [
            { type: 'session.start', data: { sessionId: 's', copilotVersion: '1.0.91', selectedModel: 'claude-opus-5.5' } },
            { type: 'tool.execution_start', data: { toolCallId: 'call_1', toolName: name, arguments: args } },
            ...(complete ? [ { type: 'tool.execution_complete', data: { toolCallId: 'call_1', ...complete } } ] : []),
            { type: 'result', exitCode: 0, usage: { premiumRequests: 1 } },
        ].map(event => JSON.stringify(event)).join('\n');

        it.each([
            [ 'a denied view',          'view',  { path: '.agents/skills/serenity-js-writing-tasks/SKILL.md' }, { success: false, error: { message: 'Permission denied', code: 'denied' } } ],
            [ 'a failed skill call',    'skill', { skill: 'serenity-js-writing-tasks' },                         { success: false, error: { message: 'Skill not found' } } ],
            [ 'a cat that exits with an error', 'bash', { command: 'cat .agents/skills/serenity-js-writing-tasks/SKILL.md' }, { success: true, shellExecution: { exitCode: 1 }, result: { content: 'No such file or directory\n<shellId: 0 completed with exit code 1>' } } ],
            [ 'a cat whose result only says how it exited', 'bash', { command: 'cat .agents/skills/serenity-js-writing-tasks/SKILL.md' }, { success: true, result: { content: 'No such file or directory\n<shellId: 0 completed with exit code 1>' } } ],
            [ 'a call without a result', 'view', { path: '.agents/skills/serenity-js-writing-tasks/SKILL.md' }, undefined ],
        ])("doesn't count %s as a read", (_, name, args, complete) => {
            expect(parseCopilotStream(copilotStream(name, args, complete), { skills }).skillReads).toEqual([]);
        });

        it('reads the name of the skill from the skill tool, whichever argument holds it', () => {
            expect(parseCopilotStream(copilotStream('skill', { name: 'serenity-js-writing-tasks' }, { success: true }), { skills }).skillReads)
                .toEqual([ { file: 'serenity-js-writing-tasks/SKILL.md', via: 'skill-tool' } ]);
        });

        it('refuses a stream without a result, which means the run ended early', () => {
            const truncated = fixture('copilot-cli.synthetic.jsonl').trim().split('\n').slice(0, -1).join('\n');

            expect(() => parseCopilotStream(truncated, { skills })).toThrow(/no result/);
        });

        it('scores a stream that a timeout cut off, without its result record, as far as it goes', () => {
            const cutOff = fixture('copilot-cli.synthetic.jsonl').trim().split('\n').slice(0, 9).join('\n');

            expect(parseCopilotStream(cutOff, { timedOut: true, skills }).skillReads).toEqual([
                { file: 'serenity-js-writing-tests/SKILL.md', via: 'skill-tool' },
                { file: 'serenity-js-screenplay/references/tasks.md', via: 'read' },
            ]);
            expect(() => parseCopilotStream(cutOff, { skills })).toThrow(/no result/);
        });

        it("refuses a stream it doesn't recognise, even after a timeout", () => {
            expect(() => parseCopilotStream('{"unexpected":true}', { timedOut: true, skills })).toThrow(/doesn't look like Copilot's JSONL/);
        });

        it("doesn't report a cost, which Copilot's stream has none of", () => {
            expect(parseCopilotStream(fixture('copilot-cli.synthetic.jsonl'), { skills }).costUsd).toBeUndefined();
        });

        it("refuses Kiro's stream, rather than scoring it as a run that read nothing", () => {
            expect(() => parseCopilotStream(fixture('kiro-v3.with-skills.jsonl'), { skills })).toThrow(/doesn't look like Copilot's JSONL/);
        });
    });

    describe('a stream whose final line was cut off', () => {

        /** `stream` with its last event cut off halfway, as a killed agent's output leaves it, with no newline after it */
        const cutOffAtItsEnd = (stream: string) => {
            const lines = stream.trim().split('\n');
            return `${ lines.slice(0, -1).join('\n') }\n${ lines.at(-1)!.slice(0, Math.floor(lines.at(-1)!.length / 2)) }`;
        };
        /** `stream` with a line that isn't JSON among its events, after its second */
        const brokenInTheMiddle = (stream: string) => {
            const lines = stream.trim().split('\n');
            return [ ...lines.slice(0, 2), '{"type":"sessionUpdate","data":', ...lines.slice(2) ].join('\n');
        };

        it("is Kiro's, scored without that line, and says it was cut off", () => {
            const stream = fixture('kiro-v3.skill-load-by-name.jsonl');
            const whole = parseKiroStream(stream, skills);
            const withoutItsLast = parseKiroStream(stream.trim().split('\n').slice(0, -1).join('\n'), skills);

            const cut = parseKiroStream(cutOffAtItsEnd(stream), skills);

            expect(whole.cutOff).toBe(false);
            expect(cut).toEqual({ ...withoutItsLast, cutOff: true });
        });

        it("is Copilot's, scored without that line after a timeout, and says it was cut off", () => {
            const stream = fixture('copilot-cli.synthetic.jsonl').trim().split('\n').slice(0, 10).join('\n');
            const withoutItsLast = parseCopilotStream(stream.split('\n').slice(0, -1).join('\n'), { timedOut: true, skills });

            const cut = parseCopilotStream(cutOffAtItsEnd(stream), { timedOut: true, skills });

            expect(parseCopilotStream(fixture('copilot-cli.synthetic.jsonl'), { skills }).cutOff).toBe(false);
            expect(cut).toEqual({ ...withoutItsLast, cutOff: true });
        });

        it("is no excuse for a line anywhere else that isn't JSON, which stops the scoring, naming its line", () => {
            expect(() => parseKiroStream(brokenInTheMiddle(fixture('kiro-v3.skill-load-by-name.jsonl')), skills)).toThrow(/line 3 of the stream isn't JSON/);
            expect(() => parseCopilotStream(brokenInTheMiddle(fixture('copilot-cli.synthetic.jsonl')), { skills })).toThrow(/line 3 of the stream isn't JSON/);
        });

        it("isn't one whose last line ends with a newline, as a whole event is written: a line that doesn't parse there stops the scoring too", () => {
            const stream = fixture('kiro-v3.skill-load-by-name.jsonl').trim().split('\n');
            const broken = `${ [ ...stream.slice(0, -1), stream.at(-1)!.slice(0, 20) ].join('\n') }\n`;

            expect(() => parseKiroStream(broken, skills)).toThrow(new RegExp(`line ${ stream.length } of the stream isn't JSON`));
        });
    });

    describe("the agent's final reply", () => {

        const kiro = (...updates: object[]) => [
            { type: 'runStarted', data: { payloadSchema: 'acp' } },
            ...updates.map(update => ({ type: 'sessionUpdate', data: { update } })),
            { type: 'runFinished', data: {} },
        ].map(event => JSON.stringify(event)).join('\n');
        const chunk = (text: string) => ({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } });
        const call = (toolCallId: string) => ({ sessionUpdate: 'tool_call', toolCallId, kind: 'read', status: 'completed', rawInput: { path: 'spec/x.spec.ts' } });

        it("is what Kiro said after its last tool call, joined from the stream's message chunks", () => {
            const stream = kiro(chunk("I'll read the spec. "), call('t1'), chunk('Added the scenario.\n\n'), chunk('Suggestions: replace PostAndCheck.'));

            expect(parseKiroStream(stream, skills).reply).toBe('Added the scenario.\n\nSuggestions: replace PostAndCheck.');
        });

        it('is empty when Kiro said nothing after its last tool call, as when a run timed out', () => {
            expect(parseKiroStream(kiro(chunk('Reading the spec.'), call('t1')), skills).reply).toBe('');
        });

        it("is Copilot's last assistant message that says something", () => {
            const stream = [
                { type: 'session.start', data: { selectedModel: 'claude-sonnet-5.5' } },
                { type: 'assistant.message', data: { messageId: 'm1', content: "I'll read the spec." } },
                { type: 'tool.execution_start', data: { toolCallId: 'c1', toolName: 'view', arguments: { path: 'spec/x.spec.ts' } } },
                { type: 'tool.execution_complete', data: { toolCallId: 'c1', success: true, result: { content: '...' } } },
                { type: 'assistant.message', data: { messageId: 'm2', content: 'Added the scenario. Suggestions: replace PostAndCheck.' } },
                { type: 'assistant.message', data: { messageId: 'm3', content: '' } },
                { type: 'result', usage: {} },
            ].map(event => JSON.stringify(event)).join('\n');

            expect(parseCopilotStream(stream, { skills }).reply).toBe('Added the scenario. Suggestions: replace PostAndCheck.');
        });

        it('is empty when Copilot said nothing after its last tool call, as when a run timed out after a progress message', () => {
            const stream = [
                { type: 'session.start', data: { selectedModel: 'claude-sonnet-5.5' } },
                { type: 'tool.execution_start', data: { toolCallId: 'c1', toolName: 'view', arguments: { path: 'spec/x.spec.ts' } } },
                { type: 'tool.execution_complete', data: { toolCallId: 'c1', success: true, result: { content: '...' } } },
                { type: 'assistant.message', data: { messageId: 'm1', content: "Now I'll add the scenario and run the tests." } },
                { type: 'tool.execution_start', data: { toolCallId: 'c2', toolName: 'bash', arguments: { command: 'npm test' } } },
                { type: 'result', usage: {} },
            ].map(event => JSON.stringify(event)).join('\n');

            expect(parseCopilotStream(stream, { skills }).reply).toBe('');
        });
    });
});

describe("what an agent's sandbox refused its shell commands", () => {

    // what mocha prints when node can't look a command up on PATH, as a sandbox that closes one of PATH's directories makes it
    const mocha = 'Error: spawn EPERM\n    at ChildProcess.spawn (node:internal/child_process:420:11)\n    at spawn (node:child_process:753:9)';
    // what npm printed in a recorded run, when Copilot's sandbox wouldn't let it read its own installation
    const npm = /Error: Cannot read package config [^\\"]*operation not permitted\./.exec(fixture('copilot-cli.npm-denied-its-installation.jsonl'))![0];
    const workingCopy = [ '/work/runs/89f7d87e', '/private/work/runs/89f7d87e' ];
    const lines = (...events: object[]) => `${ events.map(event => JSON.stringify(event)).join('\n') }\n`;

    describe('in a Kiro stream', () => {

        const update = (update: object) => ({ type: 'sessionUpdate', data: { update } });
        const call = (id: string, kind: string, title: string, rawInput: object, output: object) => [
            update({ sessionUpdate: 'tool_call', toolCallId: id, kind, title, rawInput, status: 'pending' }),
            update({ sessionUpdate: 'tool_call_update', toolCallId: id, status: 'completed', ...output }),
        ];
        const denials = (stream: string) => adapterOf('kiro').sandboxDenials(stream, workingCopy).map(String);

        it("are the processes its shell commands' output says couldn't be spawned, once each, in order, whether in their content or in their raw output", () => {
            const stream = lines(
                { type: 'runStarted', data: { payloadSchema: 'acp' } },
                ...call('1', 'execute', 'Run Command', { command: 'npm test' }, { content: [ { type: 'content', content: { type: 'text', text: `> mocha\n\n${ mocha }` } } ] }),
                ...call('2', 'execute', 'Run Command', { command: 'npx tsc' }, { rawOutput: { stdout: '', stderr: 'Error: spawn /bin/sh EACCES', exit_status: 1 } }),
                ...call('3', 'execute', 'Run Command', { command: 'npm test' }, { rawOutput: `${ mocha }\n` }),
                { type: 'runFinished' },
            );

            expect(denials(stream)).toEqual([ 'Error: spawn EPERM', 'Error: spawn /bin/sh EACCES' ]);
        });

        it("are the paths outside the working copy its shell commands were not permitted, however the command says so, and those whose place can't be told", () => {
            const stream = lines(...call('1', 'execute', 'Run Command', { command: 'npm test' }, { rawOutput: [
                npm,
                "fatal: unable to access '/Users/user/.gitconfig': Operation not permitted",
                "Error: EPERM: operation not permitted, open '/Users/user/Library/Caches/tool/index'",
                'ls: /work/runs/89f7d87e/reports: Operation not permitted',
                "Error: EPERM: operation not permitted, open '/private/work/runs/89f7d87e/notes.md'",
                'rm: notes.md: Operation not permitted',
            ].join('\n') }));

            expect(denials(stream)).toEqual([
                npm,
                "fatal: unable to access '/Users/user/.gitconfig': Operation not permitted",
                "Error: EPERM: operation not permitted, open '/Users/user/Library/Caches/tool/index'",
                // a relative path, which may be outside the working copy
                'rm: notes.md: Operation not permitted',
            ]);
        });

        it('read a long line of words joined by dots, as minified code is, in time proportional to its length', () => {
            const stream = lines(...call('1', 'execute', 'Run Command', { command: 'cat bundle.js' }, { rawOutput: `${ 'a.'.repeat(150_000) } operation not permitted` }));
            const started = performance.now();

            denials(stream);
            expect(performance.now() - started).toBeLessThan(2_000);
        });

        it("count a refusal of a file's URL outside the working copy, as any other path", () => {
            const stream = lines(...call('1', 'execute', 'Run Command', { command: 'npm test' }, { rawOutput: "Error: open 'file:///Users/user/.npmrc': operation not permitted" }));

            expect(denials(stream)).toEqual([ "Error: open 'file:///Users/user/.npmrc': operation not permitted" ]);
        });

        it("are none of a refusal in the working copy that a URL follows, whose slashes aren't a path", () => {
            const stream = lines(...call('1', 'execute', 'Run Command', { command: 'npm test' }, { rawOutput: "Error: EPERM: operation not permitted, open '/work/runs/89f7d87e/reports/index.html' (see https://docs.example.com/errors/eperm)" }));

            expect(denials(stream)).toEqual([]);
        });

        it("are a refused connection, whose URL's slashes aren't a path in the working copy", () => {
            const stream = lines(...call('1', 'execute', 'Run Command', { command: 'curl http://127.0.0.1:4170/v4/' }, { rawOutput: 'curl: (7) Failed to connect to http://127.0.0.1:4170/v4/: Operation not permitted' }));

            expect(denials(stream)).toEqual([ 'curl: (7) Failed to connect to http://127.0.0.1:4170/v4/: Operation not permitted' ]);
        });

        it("are each said with its shell call, and whether it kept the project's tests or type check from running, as in recorded runs", () => {
            // one recorded run's zsh couldn't write a here-document in the call that type checks, and a background job's nice(5)
            // was refused, though the job started; another's agent wrote a mock server to /tmp, and its zsh couldn't
            // start timeout, which was to run mocha
            const said = (file: string, id: string) => adapterOf('kiro').sandboxDenials(fixture(file), [ `/work/runs/${ id }` ])
                .map(denial => [ denial.command.split('\n')[0], denial.line, denial.keepsChecksFromRunning() ]);

            expect(said('kiro-v3.here-document-denied.jsonl', 'b0b01c8b')).toEqual([
                [ "python3 - <<'EOF'", "zsh:1: can't create temp file for here document: operation not permitted", true ],
            ]);
            expect(said('kiro-v3.mock-server-in-tmp.jsonl', 'c967713b')).toEqual([
                [ 'BASE_API_URL=http://api.mathjs.org/v4/ timeout 50 npx mocha 2>&1 | grep -v "trust settings" | tail -25', 'zsh:1: operation not permitted: timeout', false ],
                [ "cat > /tmp/mock.js <<'E'", 'zsh:1: operation not permitted: /tmp/mock.js', false ],
            ]);
            expect(said('kiro-v3.refused-here-document.jsonl', '364288ba')).toEqual([]);
        });

        it('are none of the refusals that keep nothing from running, such as a kill, renice or ulimit of what the sandbox closes', () => {
            const stream = lines(...call('1', 'execute', 'Run Command', { command: 'kill $(lsof -ti:4170); renice 10 $$; ulimit -n 99999; npm test' }, { rawOutput: [
                'zsh:kill:1: kill 4170 failed: operation not permitted',
                'bash: line 1: kill: (4170) - Operation not permitted',
                'zsh:kill:1: kill -4170 failed: operation not permitted',
                'bash: line 1: kill: (-4170) - Operation not permitted',
                'renice: 93738: setpriority: Operation not permitted',
                'bash: line 1: ulimit: open files: cannot modify limit: Operation not permitted',
                '',
                '  1 passing',
            ].join('\n') }));

            expect(denials(stream)).toEqual([]);
        });

        it("are the refusals whatever the order of their reason and path, and those that name no path, as zsh's of a process substitution", () => {
            const stream = lines(...call('1', 'execute', 'Run Command', { command: 'cat =(echo hi) && ls /Users/user/Library' }, { rawOutput: 'zsh:1: process substitution failed: operation not permitted\nls: /Users/user/Library: Operation not permitted' }));

            expect(denials(stream)).toEqual([ 'zsh:1: process substitution failed: operation not permitted', 'ls: /Users/user/Library: Operation not permitted' ]);
        });

        it('are none of the refusals in a working copy whose path has a space in it', () => {
            const stream = lines(...call('1', 'execute', 'Run Command', { command: 'npm test' }, { rawOutput: [
                "Error: EPERM: operation not permitted, open '/Users/user/My Runs/89f7d87e/notes.md'",
                "Error: EPERM: operation not permitted, open '/Users/user/My Runs/89f7d87e-other/notes.md'",
            ].join('\n') }));

            expect(adapterOf('kiro').sandboxDenials(stream, [ '/Users/user/My Runs/89f7d87e' ]).map(String)).toEqual([
                "Error: EPERM: operation not permitted, open '/Users/user/My Runs/89f7d87e-other/notes.md'",
            ]);
        });

        it('are none of what a file the agent read, or the agent itself, says', () => {
            const stream = lines(
                { type: 'runStarted', data: { payloadSchema: 'acp' } },
                ...call('1', 'read', 'Read File', { path: 'notes.md' }, { content: [ { type: 'content', content: { type: 'text', text: `${ mocha }\n${ npm }` } } ] }),
                update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: mocha } }),
                ...call('2', 'execute', 'Run Command', { command: 'npm test' }, { content: [ { type: 'content', content: { type: 'text', text: '1 passing' } } ] }),
            );

            expect(denials(stream)).toEqual([]);
        });

        it("are said without the terminal's control characters, and cut short when they're long, since they're the agent's output", () => {
            const stream = lines(...call('1', 'execute', 'Run Command', { command: 'npm test' }, { rawOutput: `\u001b[31mError: spawn EPERM\u001b[0m\r\nError: spawn ${ 'x'.repeat(500) } EACCES` }));

            expect(denials(stream)).toEqual([ 'Error: spawn EPERM', `Error: spawn ${ 'x'.repeat(186) }…` ]);
        });

        it("are said without a terminal's titles or the characters that change the direction of text", () => {
            const stream = lines(...call('1', 'execute', 'Run Command', { command: 'npm test' }, { rawOutput: '\u001b]0;title\u0007Error: \u202espawn EPERM\u2069\nError: spawn \u001b]8;;https://example.com\u001b\\link\u001b]8;;\u001b\\ EACCES' }));

            expect(denials(stream)).toEqual([ 'Error: spawn EPERM', 'Error: spawn link EACCES' ]);
        });

        it("keep what follows a terminal's command that isn't ended", () => {
            const stream = lines(...call('1', 'execute', 'Run Command', { command: 'npm test' }, { rawOutput: '\u001b]0;title Error: spawn EPERM' }));

            expect(denials(stream)).toEqual([ '0;title Error: spawn EPERM' ]);
        });

        it("are told for the tests' by the whole line, though they're said cut short", () => {
            const long = `ls: cannot access '/Users/user/.cache/${ 'node_modules/'.repeat(15) }x': Operation not permitted`;
            const stream = lines(...call('1', 'execute', 'Run Command', { command: 'npx tsc --noEmit' }, { rawOutput: long }));

            const [ denial ] = adapterOf('kiro').sandboxDenials(stream, workingCopy);
            expect(denial.keepsChecksFromRunning()).toBe(true);
            expect(denial.line).toBe(`${ [ ...long ].slice(0, 199).join('') }…`);
        });

        it('cut a long line short between characters, not inside one', () => {
            const stream = lines(...call('1', 'execute', 'Run Command', { command: 'npm test' }, { rawOutput: `Error: spawn ${ '😀'.repeat(300) } EPERM` }));

            expect(denials(stream)).toEqual([ `Error: spawn ${ '😀'.repeat(186) }…` ]);
        });

        it('are found in a stream whose last line was cut off', () => {
            const stream = `${ lines(...call('1', 'execute', 'Run Command', { command: 'npm test' }, { rawOutput: mocha })) }{"type":"sessionUpd`;

            expect(denials(stream)).toEqual([ 'Error: spawn EPERM' ]);
        });
    });

    describe('in a Copilot stream', () => {

        // as Copilot 1.0 records a shell command's end, with its sandbox's verdict in its telemetry
        const call = (id: string, toolName: string, args: object, { content = '', category, success = true, error }: { content?: string, category?: string, success?: boolean, error?: object }) => [
            { type: 'tool.execution_start', data: { toolCallId: id, toolName, arguments: args } },
            { type: 'tool.execution_complete', data: {
                toolCallId: id, success, sandboxed: true, ...error ? { error } : {},
                result: { content, detailedContent: content, structuredContent: { shellId: id } },
                toolTelemetry: { properties: { sandboxApplied: 'true', ...category ? { shell_error_category: category } : {} } },
            } },
        ];
        const annotation = '<this failure may be caused by the active sandbox policy. Do not attempt workarounds. If you suspect the sandbox blocked this, ask the user to review their sandbox policy.>';
        const denials = (stream: string) => adapterOf('copilot').sandboxDenials(stream, workingCopy).map(String);

        it("are each said with its shell call, and whether it kept the project's tests or type check from running, as in a recorded run", () => {
            // a recorded run's npm couldn't read its own package.json, in npm test and in npx eslint, as Copilot's telemetry says
            expect(adapterOf('copilot').sandboxDenials(fixture('copilot-cli.npm-denied-its-installation.jsonl'), [ '/work/runs/89f7d87e' ])
                .map(denial => [ denial.command, denial.line, denial.keepsChecksFromRunning() ])).toEqual([
                [ 'npm test', npm, true ],
                [ 'npx eslint --ext ts --config .eslintrc.js spec/math-js_api.spec.ts', npm, false ],
            ]);
            expect(adapterOf('copilot').sandboxDenials(fixture('copilot-cli.lints-without-testing.jsonl'), [ '/work/runs/ab6d7150' ])).toEqual([]);
        });

        it("are what its shell commands' output says the sandbox refused, whether they succeeded or failed", () => {
            const stream = lines(
                { type: 'session.start', data: {} },
                ...call('1', 'bash', { command: 'npm test' }, { content: mocha }),
                ...call('2', 'bash', { command: 'npx tsc' }, { success: false, error: { message: 'Error: spawnSync /bin/sh EPERM' } }),
                ...call('3', 'view', { path: 'notes.md' }, { content: `Error: spawn ls EACCES\n${ npm }` }),
                { type: 'assistant.message', data: { content: mocha } },
                { type: 'result' },
            );

            expect(denials(stream)).toEqual([ 'Error: spawn EPERM', 'Error: spawnSync /bin/sh EPERM' ]);
        });

        it("are the shell commands its sandbox denied, as Copilot's telemetry says, by what they said was refused, or else by the command, never by their last line", () => {
            const stream = lines(
                { type: 'session.start', data: {} },
                ...call('1', 'bash', { command: 'npm test' }, { content: `\n> greeter@1.0.0 test\n${ npm }\n<shellId: 1 completed with exit code 1>\n${ annotation }`, category: 'sandbox_denied' }),
                ...call('2', 'bash', { command: 'git status --short' }, { content: `fatal: not a git repository\n<shellId: 2 completed with exit code 128>\n${ annotation }`, category: 'sandbox_denied' }),
                ...call('3', 'bash', { command: 'make' }, { content: `<shellId: 3 completed with exit code 2>\n${ annotation }`, category: 'sandbox_denied' }),
                ...call('4', 'bash', { command: 'npm run lint' }, { content: 'error  Strings must use singlequote', category: 'command_failed' }),
                { type: 'result' },
            );

            expect(denials(stream)).toEqual([ npm, "Copilot's sandbox denied git status --short", "Copilot's sandbox denied make" ]);
        });

        it("are none of the refusals in the working copy its sandbox denied, and in the order of the stream's commands", () => {
            const stream = lines(
                { type: 'session.start', data: {} },
                ...call('1', 'bash', { command: 'rm notes.md' }, { content: `rm: /work/runs/89f7d87e/notes.md: Operation not permitted\n${ annotation }`, category: 'sandbox_denied' }),
                ...call('2', 'bash', { command: 'make' }, { content: `<shellId: 2 completed with exit code 2>\n${ annotation }`, category: 'sandbox_denied' }),
                ...call('3', 'bash', { command: 'npm test' }, { content: mocha }),
                { type: 'result' },
            );

            expect(denials(stream)).toEqual([ "Copilot's sandbox denied make", 'Error: spawn EPERM' ]);
        });

        it('are named by the last refusal the command printed when its refusals name no path in the working copy, or some only', () => {
            const stream = lines(
                { type: 'session.start', data: {} },
                ...call('1', 'bash', { command: 'cat ../../secret' }, { content: `cat: ../../secret: Operation not permitted\n${ annotation }`, category: 'sandbox_denied' }),
                ...call('2', 'bash', { command: 'cp ~/.ssh/id .' }, { content: `cp: ~/.ssh/id: Operation not permitted\n${ annotation }`, category: 'sandbox_denied' }),
                ...call('3', 'bash', { command: 'ls' }, { content: `ls: /work/runs/89f7d87e/a: Operation not permitted\nls: b: Operation not permitted\n${ annotation }`, category: 'sandbox_denied' }),
                { type: 'result' },
            );

            expect(denials(stream)).toEqual([ 'cat: ../../secret: Operation not permitted', 'cp: ~/.ssh/id: Operation not permitted', 'ls: b: Operation not permitted' ]);
        });

        it('are none of the commands whose network access its sandbox blocked, which are sent elsewhere, rather than refused, as in a recorded run', () => {
            // a recorded run ran mocha without the test script's BASE_API_URL, so the tests went to the project's fallback
            const recorded = readFileSync(join(import.meta.dirname, 'fixtures', 'copilot-cli.network-blocked.jsonl'), 'utf8');
            const blocked = lines(
                { type: 'session.start', data: {} },
                ...call('1', 'bash', { command: 'npx mocha' }, { content: "====\n<sandbox is active and blocked this command's network access. Do not attempt workarounds.>", category: 'sandbox_denied' }),
                { type: 'result' },
            );

            expect(denials(recorded)).toEqual([]);
            expect(denials(blocked)).toEqual([]);
        });

        it("are the commands other than the tests whose network access its sandbox blocked, by Copilot's note, since they sent no tests anywhere", () => {
            const note = "<sandbox is active and blocked this command's network access. Do not attempt workarounds.>";
            const stream = lines(
                { type: 'session.start', data: {} },
                ...call('1', 'bash', { command: 'npm install left-pad' }, { content: `npm error network\n${ note }`, category: 'sandbox_denied' }),
                { type: 'result' },
            );

            expect(denials(stream)).toEqual([ note ]);
        });

        it('are found in a result that is only text', () => {
            const stream = lines(
                { type: 'tool.execution_start', data: { toolCallId: '1', toolName: 'bash', arguments: { command: 'npm test' } } },
                { type: 'tool.execution_complete', data: { toolCallId: '1', success: false, result: mocha } },
            );

            expect(denials(stream)).toEqual([ 'Error: spawn EPERM' ]);
        });

        it('are what a recorded stream says its sandbox denied', () => {
            expect(adapterOf('copilot').sandboxDenials(fixture('copilot-cli.auto-mode.jsonl'), [ '/home/user/skill-evaluator-work/runs/e3c01675' ]).map(String))
                .toEqual([ "fatal: unable to access '/home/user/.gitconfig': Operation not permitted" ]);
        });
    });
});

describe('the shell commands an agent ran', () => {

    it("are every shell call of a Kiro stream, as its agent ran it, though it didn't complete", () => {
        // a recorded run tried a here-document, which Kiro refused to run, as it couldn't parse it, and then ran the project's tests
        expect(adapterOf('kiro').shellCalls(fixture('kiro-v3.refused-here-document.jsonl')).map(({ command }) => command.split('\n')[0])).toEqual([
            "python3 - <<'E'",
            'npm test 2>&1 | tail -30',
        ]);
    });

    it("are each said with what it printed, as a recorded run's mocha said Kiro's network policy blocked api.mathjs.org", () => {
        const calls = adapterOf('kiro').shellCalls(fixture('kiro-v3.network-policy-blocked.jsonl'));

        expect(calls.map(({ command }) => command)).toEqual([
            'npx tsc --noEmit -p . 2>&1 | grep -v "trust settings"; echo tsc=$?; timeout 50 npx cross-env BASE_API_URL=http://api.mathjs.org/v4/ mocha 2>&1 | grep -v "trust settings" | tail -20; git status --short',
            'npx cross-env BASE_API_URL=http://api.mathjs.org/v4/ mocha 2>&1 | grep -v "trust settings" | tail -20; git status --short',
        ]);
        expect(calls[1].output.join('\n')).toContain('Received string: Blocked by Kiro sandbox network policy: api.mathjs.org');
    });

    it('are every shell call of a Copilot stream, as its agent ran it', () => {
        // a recorded run linted and type checked, and stopped, without running the project's tests
        expect(adapterOf('copilot').shellCalls(fixture('copilot-cli.lints-without-testing.jsonl')).map(({ command }) => command)).toEqual([
            'git status --short && cat package.json',
            'npx eslint --config .eslintrc.js spec/math-js_api.spec.ts',
            'npx tsc --noEmit',
            'git diff --check && git diff -- spec/math-js_api.spec.ts',
        ]);
    });

    it('are found in a stream whose last line was cut off', () => {
        expect(adapterOf('copilot').shellCalls(`${ fixture('copilot-cli.lints-without-testing.jsonl') }{"type":"tool.exec`)).toHaveLength(4);
    });
});

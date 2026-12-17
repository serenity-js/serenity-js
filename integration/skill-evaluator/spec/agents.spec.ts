import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { adapterOf, ADAPTERS, AGENTS, otherProblems, versionOf } from '../src/agents/index.ts';
import { harnessSkillDirectories } from '../src/harness-skills.ts';
import { parseCopilotStream, parseKiroStream } from '../src/streams.ts';

describe('the agents', () => {

    it('are Kiro and Copilot, in the order compare.md shows their runs, each with an adapter of its own', () => {
        expect(AGENTS).toEqual([ 'kiro', 'copilot' ]);
        expect(Object.keys(ADAPTERS)).toEqual([ ...AGENTS ]);
        for (const agent of AGENTS) {
            expect(adapterOf(agent).id).toBe(agent);
        }
    });

    it('run as kiro-cli and copilot, which is what --version is asked of', () => {
        expect(AGENTS.map(agent => adapterOf(agent).executable)).toEqual([ 'kiro-cli', 'copilot' ]);
        expect(AGENTS.map(agent => adapterOf(agent).command('m', 'p').command)).toEqual([ 'kiro-cli', 'copilot' ]);
    });

    it("asks the agent's executable for its version, without what it prints on standard error", () => {
        const calls: unknown[] = [];

        expect(versionOf(adapterOf('copilot'), (command, args, options) => {
            calls.push({ command, args, options });
            return ' GitHub Copilot CLI 1.0.114.\n';
        })).toBe('GitHub Copilot CLI 1.0.114.');
        expect(calls).toEqual([ { command: 'copilot', args: [ '--version' ], options: { stdio: [ 'ignore', 'pipe', 'ignore' ] } } ]);
    });

    it("say what else of the user's would reach their runs: Copilot's personal skills only", () => {
        const home = mkdtempSync(join(tmpdir(), 'skill-evaluator-agents-home-'));
        try {
            mkdirSync(join(home, '.agents', 'skills'), { recursive: true });

            expect(adapterOf('kiro').otherProblems(home)).toEqual([]);
            expect(otherProblems([ 'kiro' ], home)).toEqual([]);
            expect(otherProblems([ 'kiro', 'copilot' ], home)).toEqual(adapterOf('copilot').otherProblems(home));
            expect(otherProblems([ 'copilot' ], home)).toHaveLength(1);
        }
        finally {
            rmSync(home, { recursive: true, force: true });
        }
    });

    it("parse their own streams: Copilot's knowing whether the run timed out, Kiro's without", () => {
        const kiroStream = readFileSync(join(import.meta.dirname, 'fixtures', 'kiro-v3.skill-load-by-name.jsonl'), 'utf8');
        const copilotStream = readFileSync(join(import.meta.dirname, 'fixtures', 'copilot-cli.auto-mode.jsonl'), 'utf8');

        const skills = harnessSkillDirectories();

        expect(adapterOf('kiro').parseStream(kiroStream, { timedOut: true, skills })).toEqual(parseKiroStream(kiroStream, skills));
        expect(adapterOf('copilot').parseStream(copilotStream, { timedOut: true, skills })).toEqual(parseCopilotStream(copilotStream, { timedOut: true, skills }));
    });

    it("say how npx skills links their skills: Kiro's into .kiro/skills, once there's a .kiro, Copilot's into .agents/skills", () => {
        expect(AGENTS.map(agent => { const { cliAgent, directory, needs } = adapterOf(agent).skills; return { cliAgent, directory, ...(needs ? { needs } : {}) }; })).toEqual([
            { cliAgent: 'kiro-cli', directory: '.kiro/skills', needs: '.kiro' },
            { cliAgent: 'github-copilot', directory: '.agents/skills' },
        ]);
    });

    it('say where their agent reads skills from, which includes where npx skills links them', () => {
        expect(AGENTS.map(agent => adapterOf(agent).skills.reads)).toEqual([
            [ '.kiro/skills' ],
            [ '.github/skills', '.agents/skills', '.claude/skills' ],
        ]);
        for (const agent of AGENTS) {
            expect(adapterOf(agent).skills.reads).toContain(adapterOf(agent).skills.directory);
        }
    });

    it("say which project directories are agents' own, rather than the project's: Kiro's .kiro, and the .agents and .claude Copilot reads skills from", () => {
        expect(AGENTS.map(agent => adapterOf(agent).skills.agentDirectories)).toEqual([ [ '.kiro' ], [ '.agents', '.claude' ] ]);
    });
});

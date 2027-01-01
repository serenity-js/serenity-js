import * as fs from 'node:fs';
import path from 'node:path';

import { expect } from '@integration/testing-tools';
import { describe, it } from 'mocha';

import { ScenarioPage } from '../src/ScenarioPage';
import { htmlReportDirectory, runExamples, runSerenityBDD } from '../src/serenityBDD';

/**
 * Serenity BDD CLI writes `summary.txt` next to the HTML report. It's the only machine-readable
 * summary of the report: the JSON files in the report directory are copies of the Serenity/JS reports
 * the CLI was given, so they can't tell us what the CLI made of them.
 * The remaining assertions read the scenario pages of the HTML report, see ScenarioPage.
 */
function summary(): Record<string, number> {
    const lines = fs.readFileSync(path.join(htmlReportDirectory, 'summary.txt'), 'utf8').split('\n');

    return Object.fromEntries(
        lines
            .map(line => line.match(/^(.+?):\s+(\d+)$/))
            .filter(match => match !== null)
            .map(match => [ match[1], Number(match[2]) ]),
    );
}

describe('Serenity BDD report', function () {

    this.timeout(120_000);

    let scenarios: Map<string, ScenarioPage>;

    /** The page of the scenario called `name`, which the report must have */
    function scenarioCalled(name: string): ScenarioPage {
        const scenario = scenarios.get(name);
        if (! scenario) {
            throw new Error(`The report has no scenario called "${ name }", only: ${ [ ...scenarios.keys() ].join(', ') }`);
        }
        return scenario;
    }

    before(async () => {
        const examples = await runExamples();

        // Mocha exits with the number of failed scenarios; two of the examples fail on purpose
        expect(examples.exitCode, `${ examples.stdout }\n${ examples.stderr }`).to.equal(2);

        const cli = await runSerenityBDD();

        // Check the CLI first: when it fails, there's no report to read, and its output explains why
        expect(cli.exitCode, `${ cli.stdout }\n${ cli.stderr }`).to.equal(0);

        const pages = ScenarioPage.allIn(htmlReportDirectory);

        expect(pages).to.have.lengthOf(6);

        scenarios = new Map(pages.map(page => [ page.name(), page ]));
    });

    it('counts the scenarios by their result', () => {
        expect(summary()).to.include({
            'Number of scenarios':  6,
            'Passed':               3,
            'Failed':               1,
            'Failed with errors':   1,
            'Pending':              1,
            'Compromised':          0,
            'Skipped':              0,
        });
    });

    it('has a page for every scenario', () => {
        expect([ ...scenarios.keys() ]).to.have.members([
            'lets a customer buy groceries',
            'rejects an incorrect total',
            'breaks when the till is offline',
            'applies a loyalty card',
            'handles refunds',
            'can be photographed and logged',
        ]);
    });

    describe('reports a scenario that', () => {

        it('passes', () => {
            const scenario = scenarioCalled('handles refunds');

            expect(scenario.result()).to.equal('SUCCESS');
            expect(scenario.failureMessage()).to.equal(undefined);
        });

        it('fails an assertion, with the assertion error', () => {
            const scenario = scenarioCalled('rejects an incorrect total');

            expect(scenario.result()).to.equal('FAILURE');
            expect(scenario.failureMessage()).to.match(
                /^AssertionError: Expected 1 to equal 2\n\nExpectation: equals\(2\)\n\nExpected number: 2\nReceived number: 1\n/,
            );
        });

        it('fails with an error, with the error message', () => {
            const scenario = scenarioCalled('breaks when the till is offline');

            expect(scenario.result()).to.equal('ERROR');
            expect(scenario.failureMessage()).to.equal('Error: The till is offline');
        });

        it('is pending', () => {
            const scenario = scenarioCalled('applies a loyalty card');

            expect(scenario.result()).to.equal('PENDING');
            expect(scenario.steps()).to.deep.equal([]);
        });
    });

    describe('lists the activities of a scenario', () => {

        it('in the order they were performed, with nested tasks and interactions', () => {
            expect(scenarioCalled('lets a customer buy groceries').steps()).to.deep.equal([
                { path: '0',     description: 'Alice buys groceries' },
                { path: '0-0',   description: 'Alice prepares the basket' },
                { path: '0-0-0', description: 'Alice adds milk to the basket' },
                { path: '0-0-1', description: 'Alice adds bread to the basket' },
                { path: '0-1',   description: 'Alice applies discount code SPRING' },
                { path: '1',     description: 'Alice ensures that 2 does equal 2' },
            ]);
        });

        it('up to the activity that failed an assertion', () => {
            expect(scenarioCalled('rejects an incorrect total').steps()).to.deep.equal([
                { path: '0', description: 'Bob adds milk to the basket' },
                { path: '1', description: 'Bob ensures that 1 does equal 2' },
            ]);
        });

        it('up to the activity that threw an error', () => {
            expect(scenarioCalled('breaks when the till is offline').steps()).to.deep.equal([
                { path: '0', description: 'Cathy adds milk to the basket' },
                { path: '1', description: 'Cathy pays at the till' },
            ]);
        });
    });

    describe('shows the tags', () => {

        it('of a scenario', () => {
            expect(scenarioCalled('handles refunds').tags()).to.include.members([
                'Refunds',
                'SHOP-1 (issue)',
                'SHOP-2 (issue)',
                'Shopping Basket (feature)',
            ]);

            expect(scenarioCalled('can be photographed and logged').tags()).to.include.members([
                'Evidence',
            ]);
        });

        it('of the capability the scenarios belong to', () => {
            for (const scenario of scenarios.values()) {
                expect(scenario.tags(), scenario.name()).to.include('Shopping (capability)');
            }
        });
    });

    describe('places a scenario in the requirements hierarchy', () => {

        it('with the capability and the feature it belongs to', () => {
            expect(scenarioCalled('rejects an incorrect total').breadcrumbs()).to.deep.equal([
                'Home', 'Shopping', 'Shopping basket', 'Rejects an incorrect total',
            ]);

            expect(scenarioCalled('can be photographed and logged').breadcrumbs()).to.deep.equal([
                'Home', 'Shopping', 'Receipts', 'Can be photographed and logged',
            ]);
        });
    });

    describe('shows the artifacts', () => {

        it('such as a photo attached by an interaction', () => {
            const scenario = scenarioCalled('can be photographed and logged');

            expect(scenario.steps().map(step => step.description)).to.deep.equal([
                `Erin logs: 'milk', 'bread'`,
                'Erin takes a photo of the receipt',
            ]);

            const [ screenshot ] = scenario.screenshots();

            expect(screenshot).to.match(/^photo-receipt-[0-9a-f]+\.png$/);
            expect(fs.existsSync(path.join(htmlReportDirectory, screenshot))).to.equal(true);
        });
    });
});

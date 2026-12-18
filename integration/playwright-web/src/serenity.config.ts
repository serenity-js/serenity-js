import { DotReporter, TestRunnerTagger } from '@integration/testing-tools';
import { configure, Duration, engage, NoOpDiffFormatter } from '@serenity-js/core';
import { TestRunArchiver } from '@serenity-js/html-reporter';
import * as playwright from 'playwright';

import { Actors } from './Actors';

let browser: playwright.Browser;

configure({
    diffFormatter: new NoOpDiffFormatter(),
    crew: [
        new DotReporter(),
        new TestRunnerTagger('playwright'),
        // Photographer.whoWill(TakePhotosOfFailures),
        TestRunArchiver.fromJSON({ outputDirectory: './target/html-report' }),
        // ConsoleReporter.forDarkTerminals(),
        // new StreamReporter(fs.createWriteStream('./events.ndjson'))
    ]
});

export const mochaHooks = {
    async beforeAll(): Promise<void> {
        browser = await playwright.chromium.launch({
            headless: true
        });

        engage(new Actors(
            browser,
            { baseURL: `http://localhost:${process.env.PORT || '8080'}` },
            {
                defaultNavigationTimeout:   Duration.ofSeconds(1).inMilliseconds(),
                defaultTimeout:             Duration.ofMilliseconds(750).inMilliseconds(),
            }
        ));
    },

    async afterAll(): Promise<void> {
        if (browser) {
            await browser.close()
        }
    }
}

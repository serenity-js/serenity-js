import type { QuestionAdapter } from '@serenity-js/core';
import { Question, Task } from '@serenity-js/core';
import type { PageElement } from '@serenity-js/web';
import { Attribute, By, Click, PageElement as PE, Text } from '@serenity-js/web';

import { InteractionObject } from '../common/InteractionObject.serenity.js';

const DOT_SELECTOR = By.css('.exec-history-dot');

export interface ExecutionHistoryDotEntry {
    type: string;
    title: string;
    icon: string;
}

class ExecutionHistoryDotOutcome {
    static of = <NET>(item: PageElement<NET>): Question<Promise<ExecutionHistoryDotEntry>> => {
        const dot = PE.located(DOT_SELECTOR).of(item).describedAs('dot within item');
        return Question.fromObject({
            type: Attribute.called('class').of(dot).as(classAttribute => {
                const match = classAttribute.match(/exec-history-dot--(\S+)/);
                return match ? match[1] : '';
            }),
            title: Attribute.called('aria-label').of(item),
            icon: Text.of(dot).trim(),
        }).describedAs('execution history dot outcome');
    };
}

/**
 * Interaction object representing the **Execution History** of a scenario in the HTML report:
 * one entry per run the scenario was part of, oldest first, grouped by date.
 * Selecting an entry shows the scenario's results from that run.
 *
 * Usually accessed through {@link ScenarioDetailView.executionHistory}.
 *
 * ## Usage in an integration test
 *
 * ```ts
 * await actor.attemptsTo(
 *   scenarioDetailView.executionHistory().clickRun(0),
 *   Ensure.that(scenarioDetailView.executionHistory().activeRunCount(), equals(1)),
 * );
 * ```
 *
 * @group Interaction Objects
 */
export class ExecutionHistory<NET> extends InteractionObject<NET> {

    // Structure — page elements
    private readonly titleElement = this.rootElement.element(By.css('.card-title')).describedAs('execution history title');
    private readonly summaryElement = this.rootElement.element(By.css('.exec-history-summary')).describedAs('execution history summary');
    private readonly dots = this.rootElement.elements(DOT_SELECTOR).describedAs('execution history dots');
    private readonly items = this.rootElement.elements(By.css('.exec-history-item')).describedAs('execution history items');
    private readonly activeItems = this.rootElement.elements(By.css('.exec-history-item--active')).describedAs('active execution history items');
    private readonly dateHeaders = this.rootElement.elements(By.css('.exec-history-date')).describedAs('execution history date headers');
    private readonly labelElements = this.rootElement.elements(By.css('.exec-history-label')).describedAs('execution history labels');

    // Behaviour — questions

    title = (): QuestionAdapter<string> =>
        this.titleElement.text().trim()
            .describedAs('execution history title');

    summary = (): QuestionAdapter<string> =>
        this.summaryElement.text().trim()
            .describedAs('execution history summary text');

    dotCount = (): Question<Promise<number>> =>
        this.dots.count()
            .describedAs('number of execution history dots');

    activeRunCount = (): Question<Promise<number>> =>
        this.activeItems.count()
            .describedAs('number of active runs');

    dateGroupCount = (): Question<Promise<number>> =>
        this.dateHeaders.count()
            .describedAs('number of date groups');

    runLabel = (): QuestionAdapter<string> =>
        this.labelElements.first().text().trim()
            .describedAs('run label');

    dotOutcomes = (): Question<Promise<ExecutionHistoryDotEntry[]>> =>
        this.items
            .eachMappedTo(ExecutionHistoryDotOutcome)
            .describedAs('execution history dot outcomes');

    // Behaviour — tasks

    clickRun = (index: number): Task =>
        Task.where(`#actor clicks execution history run at index ${index}`,
            Click.on(this.items.nth(index).describedAs(`execution history run #${index}`)),
        );
}

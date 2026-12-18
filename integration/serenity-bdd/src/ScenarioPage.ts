import * as fs from 'node:fs';
import path from 'node:path';

export interface Step {
    path: string;
    description: string;
}

/**
 * The parts of a scenario page of a Serenity BDD report
 * that the specs make assertions on.
 *
 * The page is HTML produced by the Serenity BDD CLI. To keep the specs
 * from breaking when the report's layout changes, only the following elements are read:
 * - `<title>`, which holds the scenario name,
 * - `<span class="(top-level|nested|nested-group)-step">`, one per activity,
 *   each preceded by `<a name="0-1">` that identifies its position in the activity tree,
 * - `<span class="error-message-title">`, which holds the failure message,
 * - `<a class="tagLink">`, one per tag,
 * - `<span class="breadcrumbs">`, which holds the capability and the feature the scenario belongs to,
 * - the first `<em>`, which holds the result of the scenario.
 */
export class ScenarioPage {

    /**
     * Scenario pages are the only pages with a table of steps, named `<title>` after the scenario.
     */
    static allIn(directory: string): ScenarioPage[] {
        return fs.readdirSync(directory)
            .filter(file => file.endsWith('.html'))
            .map(file => fs.readFileSync(path.join(directory, file), 'utf8'))
            .filter(html => html.includes('class="step-table"'))
            .map(html => new ScenarioPage(html));
    }

    constructor(private readonly html: string) {
    }

    name(): string {
        return this.first(/<title>([\s\S]*?)<\/title>/);
    }

    result(): string {
        return this.first(/<em>(\w+)<\/em>/);
    }

    steps(): Step[] {
        const pattern = /<a name="(\d+(?:-\d+)*)"><\/a>[\s\S]*?<span class="(?:top-level|nested|nested-group)-step">([\s\S]*?)<\/span>/g;

        return [ ...this.html.matchAll(pattern) ].map(match => ({
            path:        match[1],
            description: text(match[2]),
        }));
    }

    failureMessage(): string | undefined {
        const match = this.html.match(/<span class="error-message error-message-title">([\s\S]*?)<\/span>/);

        return match ? text(match[1]) : undefined;
    }

    /**
     * Home > capability > feature > scenario
     */
    breadcrumbs(): string[] {
        return this.first(/<span class="breadcrumbs">([\s\S]*?)<\/span>/)
            .split('>')
            .map(item => item.trim())
            .filter(item => item.length > 0);
    }

    tags(): string[] {
        return [ ...this.html.matchAll(/<a class="tagLink"[^>]*>([\s\S]*?)<\/a>/g) ]
            .map(match => text(match[1]));
    }

    screenshots(): string[] {
        return [ ...this.html.matchAll(/<img src="([^"]+)"[^>]*class="screenshot"/g) ]
            .map(match => match[1]);
    }

    private first(pattern: RegExp): string {
        const match = this.html.match(pattern);

        if (! match) {
            throw new Error(`Couldn't find ${ pattern } in the scenario page`);
        }

        return text(match[1]);
    }
}

function text(html: string): string {
    return html
        .replaceAll(/<!--[\s\S]*?-->/g, '')
        .replaceAll(/\s+/g, ' ')
        .replaceAll(/<br\s*\/?>/gi, '\n')
        .replaceAll(/<[^>]+>/g, '')
        .replaceAll('&quot;', '"')
        .replaceAll('&apos;', "'")
        .replaceAll('&#39;', "'")
        .replaceAll('&lt;', '<')
        .replaceAll('&gt;', '>')
        .replaceAll('&amp;', '&')
        .trim();
}

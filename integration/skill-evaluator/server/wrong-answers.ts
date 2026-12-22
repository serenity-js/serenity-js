// The answers the local API server gives wrongly while a case's done checks run: the right answer to one request,
// changed, and every other answer as it is. A case's case.json says which, with `wrongAnswers`; the harness writes them
// to a file the server reads on each request, so it can set them for one `npm test` and clear them for the next.
import { existsSync, readFileSync } from 'node:fs';

/** The math.js API's answer to a request whose right answer is `result`, which it answers with `answer` instead */
export interface WrongMathjsAnswer {
    api: 'mathjs';
    result: string;
    answer: string;
}

/** The Frankfurter API's rate of `symbol` for `base`, which it answers with `answer` instead */
export interface WrongFrankfurterAnswer {
    api: 'frankfurter';
    base: string;
    symbol: string;
    answer: number;
}

export type WrongAnswer = WrongMathjsAnswer | WrongFrankfurterAnswer;

export class WrongAnswers {

    static none(): WrongAnswers {
        return new WrongAnswers([]);
    }

    static of(answers: readonly WrongAnswer[]): WrongAnswers {
        return new WrongAnswers(answers);
    }

    /**
     * The answers a JSON file lists; none when it's missing or empty. The harness writes it, so one that isn't a list
     * is refused, rather than answered as if there were none, which would let a run's tests pass against the right answer
     */
    static readFrom(file: string): WrongAnswers {
        if (! existsSync(file)) {
            return WrongAnswers.none();
        }
        const text = readFileSync(file, 'utf8');
        if (text.trim() === '') {
            return WrongAnswers.none();
        }
        const parsed: unknown = JSON.parse(text);
        if (! Array.isArray(parsed)) {
            throw new TypeError(`${ file } should hold a list of wrong answers`);
        }
        return WrongAnswers.of(parsed as WrongAnswer[]);
    }

    private readonly answers: readonly WrongAnswer[];

    private constructor(answers: readonly WrongAnswer[]) {
        this.answers = answers;
    }

    /** `results`, the math.js API's right answers, with each that has a wrong answer changed, and whether any was */
    mathjs(results: readonly string[]): { results: string[], wrong: boolean } {
        const changed = results.map(result => this.answers.find((each): each is WrongMathjsAnswer => each.api === 'mathjs' && each.result === result)?.answer);
        return { results: results.map((result, index) => changed[index] ?? result), wrong: changed.some(answer => answer !== undefined) };
    }

    /** `rates`, the Frankfurter API's right rates for `base`, with each that has a wrong answer changed, and whether any was */
    frankfurter(base: string, rates: Readonly<Record<string, number>>): { rates: Record<string, number>, wrong: boolean } {
        const changed = Object.keys(rates).flatMap(symbol => {
            const found = this.answers.find((each): each is WrongFrankfurterAnswer => each.api === 'frankfurter' && each.base === base && each.symbol === symbol);
            return found ? [ [ symbol, found.answer ] as const ] : [];
        });
        return { rates: { ...rates, ...Object.fromEntries(changed) }, wrong: changed.length > 0 };
    }
}

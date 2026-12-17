// A shell command, as an agent's shell tool runs it, and the files whose contents it prints. It's read as bash splits
// it, far enough to tell which files it reads and from which directory: quotes, escapes, comments, heredocs,
// redirections, command substitutions, subshells, and the cd, pushd and popd that change the directory. It isn't a
// full parser: a command it can't make out, such as one with a quote that never closes, is read as well as it can be.
import { posix } from 'node:path';

/** A word, an operator that ends a command, or a redirection, from file descriptor `fd`, whose target is the next word */
type Token = { word: string } | { operator: string } | { redirect: string, fd: string | undefined };

// the longest first, so that && isn't read as two &s; a backtick opens or closes a command substitution
const OPERATORS = [ '&&', '||', ';;', ';', '|&', '|', '&', '\n', '(', ')', '`' ];

// a redirection; <<< and << are read apart, as a here-string and a heredoc
const REDIRECTION = /^(&>>?|>>|>\||>&|>|<&|<>|<)/;

// a heredoc's start, <<EOF, <<'EOF', <<"EOF", <<\EOF or <<-EOF, with its delimiter
const HEREDOC = /^<<(-?)\s*\\?(["']?)([\w.-]+)\2/;

// the characters a backslash takes the meaning of, outside quotes; before any other, as in a Windows path, it stays as it is
const ESCAPED = new Set([ ' ', '\t', '"', "'", '\\', '$', '`', '&', ';', '|', '(', ')', '<', '>', '#', '*', '?', '{', '}', '[', ']', '!' ]);

// the characters a backslash takes the meaning of, in double quotes
const ESCAPED_IN_DOUBLE_QUOTES = new Set([ '"', '\\', '$', '`', '\n' ]);

/**
 * Splits a command into words, operators and redirections, as a shell does:
 * - a quoted argument stays one word, with its quotes taken off, and so does a word with an escaped space. A backslash
 *   before a newline continues the line, and a backslash before a character a shell doesn't treat specially, as in a
 *   Windows path, stays as it is
 * - a command substitution, `$(…)` or backticks, is read as the commands it runs, in double quotes too
 * - a comment, from a # that starts a word to the end of its line, and a heredoc's body, up to its delimiter, are left
 *   out, so the apostrophes in either aren't taken for quotes
 * - a command with a quote that never closes is split with its quotes as they are, rather than read as one long word
 */
class Lexer {

    /** The tokens of `text` */
    static tokensOf(text: string): Token[] {
        const quoted = new Lexer(text, true).tokens();
        return quoted ?? new Lexer(text, false).tokens()!;
    }

    private readonly text: string;
    private readonly quoting: boolean;
    private readonly found: Token[] = [];
    private index = 0;
    private word: string | undefined;
    private quote: string | undefined;
    // whether the line is inside an arithmetic expression, as `$((1 <<` is, where << shifts rather than starts a heredoc
    private inArithmetic = false;
    // the command substitutions opened in double quotes, each with the quoted word it's in, and the parentheses opened in it
    private readonly substitutions: Array<{ closedBy: string, word: string | undefined, depth: number }> = [];
    // the heredocs started on the current line, whose bodies follow it, and whether each takes tabs off its lines
    private readonly heredocs: Array<{ delimiter: string, tabs: boolean }> = [];

    private constructor(text: string, quoting: boolean) {
        this.text = text;
        this.quoting = quoting;
    }

    /** The tokens, or undefined when a quote never closes */
    private tokens(): Token[] | undefined {
        for (; this.index < this.text.length; this.index++) {
            this.next();
        }
        if (this.quote) {
            return undefined;
        }
        this.endWord();
        return this.found;
    }

    private get character(): string {
        return this.text[this.index];
    }

    private startsWith(text: string): boolean {
        return this.text.startsWith(text, this.index);
    }

    private next(): void {
        if (this.character === '\n') {
            this.inArithmetic = false;
        }
        if (this.quote === "'") {
            this.inSingleQuotes();
        }
        else if (this.quote === '"') {
            this.inDoubleQuotes();
        }
        else if (! this.escaped() && ! this.hereString() && ! this.heredoc() && ! this.heredocBodies() && ! this.comment() && ! this.openedQuote() && ! this.redirection()) {
            this.operatorOrCharacter();
        }
    }

    private inSingleQuotes(): void {
        if (this.character === this.quote) {
            this.quote = undefined;
        }
        else {
            this.word += this.character;
        }
    }

    private inDoubleQuotes(): void {
        const opens = this.startsWith('$(') && ! this.startsWith('$((') ? '$(' : this.character === '`' ? '`' : undefined;
        if (opens) {
            this.substitutions.push({ closedBy: opens === '$(' ? ')' : '`', word: this.word, depth: 0 });
            this.word = undefined;
            this.quote = undefined;
            this.found.push({ operator: opens === '$(' ? '(' : '`' });
            this.index += opens.length - 1;
        }
        else if (this.character === '\\' && ESCAPED_IN_DOUBLE_QUOTES.has(this.text[this.index + 1])) {
            const next = this.text[++this.index];
            this.word += next === '\n' ? '' : next;
        }
        else if (this.character === this.quote) {
            this.quote = undefined;
        }
        else {
            this.word += this.character;
        }
    }

    /** A backslash, outside quotes */
    private escaped(): boolean {
        if (this.character !== '\\' || this.index + 1 >= this.text.length) {
            return false;
        }
        const next = this.text[this.index + 1];
        if (next === '\n') {
            this.index++;
        }
        else if (ESCAPED.has(next)) {
            this.word = (this.word ?? '') + next;
            this.index++;
        }
        else {
            this.word = (this.word ?? '') + this.character;
        }
        return true;
    }

    /** A here-string, <<<text, redirects its text, which is no file; its three <s go together, so the last two can't start a heredoc */
    private hereString(): boolean {
        if (! this.startsWith('<<<')) {
            return false;
        }
        this.endWord();
        this.found.push({ redirect: '<<<', fd: undefined });
        this.index += 2;
        return true;
    }

    /** A heredoc's start, whose body, on the lines after this one, up to its delimiter, is text, not commands */
    private heredoc(): boolean {
        const heredoc = this.startsWith('<<') && ! this.inArithmetic ? HEREDOC.exec(this.text.slice(this.index, this.index + 256)) : null;
        if (! heredoc) {
            return false;
        }
        this.endWord();
        this.heredocs.push({ delimiter: heredoc[3], tabs: heredoc[1] === '-' });
        this.index += heredoc[0].length - 1;
        return true;
    }

    /** The end of a line that started heredocs: their bodies follow it, one after another */
    private heredocBodies(): boolean {
        if (this.character !== '\n' || this.heredocs.length === 0) {
            return false;
        }
        this.endWord();
        this.found.push({ operator: '\n' });
        let next = this.index + 1;
        for (const { delimiter, tabs } of this.heredocs.splice(0)) {
            while (next < this.text.length) {
                const newline = this.text.indexOf('\n', next);
                const line = this.text.slice(next, newline === -1 ? this.text.length : newline);
                next = newline === -1 ? this.text.length : newline + 1;
                if ((tabs ? line.replace(/^\t+/, '') : line) === delimiter) {
                    break;
                }
            }
        }
        this.index = next - 1;
        return true;
    }

    /** A # that starts a word starts a comment, to the end of its line, whose apostrophes are no quotes */
    private comment(): boolean {
        if (this.character !== '#' || this.word !== undefined) {
            return false;
        }
        const newline = this.text.indexOf('\n', this.index);
        this.index = (newline === -1 ? this.text.length : newline) - 1;
        return true;
    }

    private openedQuote(): boolean {
        if (! this.quoting || (this.character !== '"' && this.character !== "'")) {
            return false;
        }
        this.quote = this.character;
        this.word ??= '';
        return true;
    }

    /**
     * A redirection, right after a word too, as in a.md>b.md, and from a file descriptor, such as 2>, which is no word;
     * >&2 and <&0 duplicate a descriptor, and have no file
     */
    private redirection(): boolean {
        const redirection = '<>&'.includes(this.character) && ! this.inArithmetic ? REDIRECTION.exec(this.text.slice(this.index, this.index + 3)) : null;
        if (! redirection) {
            return false;
        }
        const fd = this.word !== undefined && /^\d+$/.test(this.word) ? this.word : undefined;
        if (fd !== undefined) {
            this.word = undefined;
        }
        this.endWord();
        this.index += redirection[0].length - 1;
        const duplicated = /^(\d+|-)/.exec(this.text.slice(this.index + 1, this.index + 12));
        if ((redirection[0] === '>&' || redirection[0] === '<&') && duplicated) {
            this.index += duplicated[0].length;
        }
        else {
            this.found.push({ redirect: redirection[0], fd });
        }
        return true;
    }

    private operatorOrCharacter(): void {
        if (this.startsWith('((')) {
            this.inArithmetic = true;
        }
        else if (this.startsWith('))')) {
            this.inArithmetic = false;
        }
        const operator = OPERATORS.find(candidate => this.startsWith(candidate));
        if (operator && this.closesSubstitution(operator)) {
            return;
        }
        if (operator) {
            this.endWord();
            this.found.push({ operator });
            this.index += operator.length - 1;
        }
        else if (/\s/.test(this.character)) {
            this.endWord();
        }
        else {
            this.word = (this.word ?? '') + this.character;
        }
    }

    /** Whether `operator` ends a command substitution opened in double quotes, which goes back to the quoted word around it */
    private closesSubstitution(operator: string): boolean {
        const substitution = this.substitutions.at(-1);
        if (! substitution) {
            return false;
        }
        if (operator === substitution.closedBy && substitution.depth === 0) {
            this.endWord();
            this.found.push({ operator });
            this.substitutions.pop();
            this.word = substitution.word;
            this.quote = '"';
            return true;
        }
        substitution.depth += operator === '(' ? 1 : operator === ')' ? -1 : 0;
        return false;
    }

    private endWord(): void {
        if (this.word !== undefined) {
            this.found.push({ word: this.word });
        }
        this.word = undefined;
    }
}

// the commands that print a file's contents; sed only with -n, which prints the lines it selects
const READERS = new Set([ 'cat', 'head', 'tail', 'less', 'more', 'bat' ]);

// the words that can start a command without being its name: the shell's keywords, and the commands that run another,
// with the options of theirs that take a value
const KEYWORDS = new Set([ '{', '}', '!', 'if', 'then', 'else', 'elif', 'fi', 'while', 'until', 'do', 'done', 'case', 'esac' ]);
const PREFIXES = new Set([ 'sudo', 'command', 'builtin', 'env', 'nohup', 'exec', 'nice', 'timeout', 'time' ]);
const OPTIONS_WITH_VALUES = new Set([ '-n', '-u', '-g', '-C', '-s', '-k', '--signal', '--kill-after', '--user', '--group', '--adjustment' ]);

/** One command of a shell command: its name, its arguments, and the files of its standard input's redirections. */
class SimpleCommand {

    /**
     * The command its words run: the keywords, the prefixes, with their options and timeout's duration, and the
     * variable assignments before its name are left out, and its name is a path's last part, as for `/bin/cat`
     */
    static of(words: readonly string[], inputs: readonly string[]): SimpleCommand {
        let index = 0;
        while (index < words.length) {
            const word = words[index];
            if (KEYWORDS.has(word) || /^\w+=/.test(word)) {
                index++;
            }
            else if (PREFIXES.has(word)) {
                index++;
                while (index < words.length && words[index].startsWith('-') && words[index] !== '-') {
                    index += OPTIONS_WITH_VALUES.has(words[index]) ? 2 : 1;
                }
                // timeout's duration, before the command it runs
                index += word === 'timeout' && index < words.length ? 1 : 0;
            }
            else {
                break;
            }
        }
        const name = words[index]?.replace(/^\\/, '');
        return new SimpleCommand(name === undefined ? undefined : posix.basename(name), words.slice(index + 1), inputs);
    }

    readonly name: string | undefined;
    readonly args: readonly string[];
    readonly inputs: readonly string[];

    private constructor(name: string | undefined, args: readonly string[], inputs: readonly string[]) {
        this.name = name;
        this.args = args;
        this.inputs = inputs;
    }

    /** Whether it prints a file's contents: sed only when it's quiet, and changes nothing */
    readsContents(): boolean {
        if (this.name !== 'sed') {
            return this.name !== undefined && READERS.has(this.name);
        }
        const flags = this.args.filter(arg => /^-[a-zA-Z]+$/.test(arg)).join('');
        const quiet = flags.includes('n') || this.args.includes('--quiet') || this.args.includes('--silent');
        const inPlace = flags.includes('i') || this.args.some(arg => /^(-i|--in-place)/.test(arg));
        return quiet && ! inPlace;
    }

    /** The files it reads, when it prints their contents: those it names, and those of its input redirections */
    files(): readonly string[] {
        return this.readsContents() ? [ ...this.args, ...this.inputs ] : [];
    }

    changesDirectory(): boolean {
        return this.name === 'cd' || this.name === 'pushd' || this.name === 'popd';
    }

    /** The directory `cd` or `pushd` is given, after its options, such as -P or -- */
    target(): string | undefined {
        const rest = [ ...this.args ];
        while (rest.length > 0 && rest[0] !== '-' && rest[0].startsWith('-')) {
            if (rest.shift() === '--') {
                break;
            }
        }
        return rest[0];
    }

    /** Whether `pushd` or `popd` is given a place in the directory stack, such as +1, which rotates it, or removes from it */
    namesPlaceInStack(): boolean {
        return this.args.some(arg => /^[+-]\d+$/.test(arg));
    }
}

const HOME = /^(~|\$HOME|\$\{HOME\})$/;
const PWD = /^(\$PWD|\$\{PWD\})(?=\/|$)/;

/** The directory a shell command is in, as its cd, pushd and popd change it, and its subshells keep theirs apart. */
export class WorkingDirectory {

    static at(directory: string | undefined): WorkingDirectory {
        return new WorkingDirectory(directory || undefined);
    }

    /** Undefined when the command changed to a directory it doesn't name, such as with `cd` or `cd ~` */
    private current: string | undefined;
    private previous: string | undefined;
    private readonly pushed: Array<string | undefined> = [];
    private readonly subshells: Array<string | undefined> = [];

    private constructor(directory: string | undefined) {
        this.current = directory;
    }

    /**
     * A path as a command names it, resolved against this directory: as it's written when the directory isn't known,
     * or when it's absolute. A path under ~ or a variable, such as $HOME, is as good as absolute, since the skill
     * directories are found anywhere in it; $PWD is this directory. Windows' backslashes are read as slashes.
     */
    resolve(path: string): string | undefined {
        const written = path.replaceAll('\\', '/');
        if (PWD.test(written)) {
            return this.current === undefined ? undefined : posix.join(this.current, written.replace(PWD, '.'));
        }
        return this.current === undefined || /^[/~$]/.test(written) ? posix.normalize(written) : posix.join(this.current, written);
    }

    /** Runs `command`'s cd, pushd or popd */
    change(command: SimpleCommand): void {
        if (command.name === 'cd') {
            const target = command.target();
            this.moveTo(target === '-' ? this.previous : this.resolveTarget(target));
        }
        else if (command.name === 'pushd') {
            this.pushed.push(this.current);
            this.moveTo(command.namesPlaceInStack() ? undefined : this.resolveTarget(command.target()));
        }
        // popd +1 removes a directory from the stack, and leaves the current one; popd with nothing pushed fails
        else if (command.name === 'popd' && ! command.namesPlaceInStack() && this.pushed.length > 0) {
            this.moveTo(this.pushed.pop());
        }
    }

    enterSubshell(): void {
        this.subshells.push(this.current);
    }

    leaveSubshell(): void {
        if (this.subshells.length > 0) {
            this.current = this.subshells.pop();
        }
    }

    private moveTo(directory: string | undefined): void {
        this.previous = this.current;
        this.current = directory;
    }

    private resolveTarget(target: string | undefined): string | undefined {
        return target === undefined || HOME.test(target) ? undefined : this.resolve(target);
    }
}

/**
 * A shell command, as an agent's shell tool runs it, such as
 * `cd .kiro/skills/serenity-js-screenplay/references; sed -n 20,80p questions.md`.
 */
export class ShellCommand {

    static parse(text: string): ShellCommand {
        return new ShellCommand(Lexer.tokensOf(text));
    }

    private readonly tokens: readonly Token[];

    private constructor(tokens: readonly Token[]) {
        this.tokens = tokens;
    }

    /**
     * The commands it runs, each by its name, a path's last part, its arguments, the files its redirections name, and
     * all its words, the variable assignments and prefixes before its name included, as SimpleCommand reads them, in
     * order, leaving out the empty ones between operators
     */
    commands(): Array<{ name: string, args: readonly string[], targets: readonly string[], words: readonly string[] }> {
        const commands: Array<{ name: string, args: readonly string[], targets: readonly string[], words: readonly string[] }> = [];
        let words: string[] = [];
        let targets: string[] = [];
        let redirected = false;
        const endOfCommand = () => {
            const command = SimpleCommand.of(words, []);
            if (command.name !== undefined) {
                commands.push({ name: command.name, args: command.args, targets, words });
            }
            words = [];
            targets = [];
        };
        for (const token of this.tokens) {
            if ('word' in token) {
                (redirected ? targets : words).push(token.word);
                redirected = false;
            }
            else if ('redirect' in token) {
                redirected = true;
            }
            else {
                endOfCommand();
                redirected = false;
            }
        }
        endOfCommand();
        return commands;
    }

    /**
     * The files whose contents it prints, with `cat`, `head`, `tail`, `less`, `more`, `bat` or `sed -n`: every one a
     * reading command names, or reads from its standard input's redirection, `<`. A here-string's text, and the file of
     * an output redirection, `>`, `>>` or `&>`, aren't read.
     *
     * Each path is resolved against the directory the command is in: `cwd`, the call's own, where the agent's tool
     * gives one, as each `cd`, `pushd` and `popd` before it changes it, `cd -` included. A subshell keeps its directory
     * to itself: one in parentheses, in a command substitution, in a pipeline or in the background. A path the command
     * names relative to a directory it doesn't name, such as after `cd ~`, is left as it's written.
     *
     * A command right after `||` only runs when the one before it fails, so what it names isn't read, nor what a pipe
     * or a line break carries on to. One after `&&`, or before `||`, is: in `a || b && c`, c runs when a succeeds.
     * A list ends at `;`, an unescaped line break that doesn't follow an operator, `&`, or the parenthesis that closes
     * the one it's in.
     */
    fileReads(cwd?: string): string[] {
        const directory = WorkingDirectory.at(cwd);
        const files: string[] = [];
        let words: string[] = [];
        let inputs: string[] = [];
        let redirect: { redirect: string, fd: string | undefined } | undefined;
        // whether the command is part of a pipeline, whose commands each run in a subshell, and whether it's in backticks
        let piped = false;
        let inBackticks = false;
        // whether the command is after a `||` of its list, which runs it only when the command before it fails, and the
        // same for each list the parentheses, or backticks, around this one are in
        let afterOr = false;
        const outer: boolean[] = [];
        // whether the last operator expects a command after it, so that a line break after it doesn't end the list
        let expectsCommand = false;
        const endOfCommand = (operator?: string) => {
            const command = SimpleCommand.of(words, inputs);
            const inSubshell = piped || operator === '|' || operator === '|&' || operator === '&';
            if (command.changesDirectory() && ! inSubshell) {
                directory.change(command);
            }
            if (! afterOr) {
                files.push(...command.files().flatMap(path => directory.resolve(path) ?? []));
            }
            words = [];
            inputs = [];
            redirect = undefined;
        };
        for (const token of this.tokens) {
            if ('word' in token) {
                if (redirect === undefined) {
                    words.push(token.word);
                }
                // only a command's standard input, < or 0<, is what it reads
                else if ((redirect.redirect === '<' || redirect.redirect === '<>') && (redirect.fd ?? '0') === '0') {
                    inputs.push(token.word);
                }
                redirect = undefined;
            }
            else if ('redirect' in token) {
                redirect = token;
            }
            else {
                const empty = words.length === 0 && inputs.length === 0;
                endOfCommand(token.operator);
                piped = token.operator === '|' || token.operator === '|&';
                if (token.operator === '(' || (token.operator === '`' && ! inBackticks)) {
                    directory.enterSubshell();
                    outer.push(afterOr);
                }
                else if (token.operator === ')' || token.operator === '`') {
                    directory.leaveSubshell();
                    afterOr = outer.pop() ?? false;
                }
                else if (token.operator === '||') {
                    afterOr = true;
                }
                else if (token.operator === '&&') {
                    // a command after && runs when the one before it succeeds, in its own list: not skipped, unless the
                    // group it's in is
                    afterOr = outer.at(-1) ?? false;
                }
                else if (token.operator === ';' || token.operator === ';;' || token.operator === '&' || (token.operator === '\n' && ! (empty && expectsCommand))) {
                    afterOr = outer.at(-1) ?? false;
                }
                if (token.operator !== '\n' || ! empty) {
                    expectsCommand = [ '||', '&&', '|', '|&' ].includes(token.operator);
                }
                inBackticks = token.operator === '`' ? ! inBackticks : inBackticks;
            }
        }
        endOfCommand();
        return files;
    }
}

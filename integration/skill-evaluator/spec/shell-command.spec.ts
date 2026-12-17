import { describe, expect, it } from 'vitest';

import { harnessSkillDirectories } from '../src/harness-skills.ts';
import { ShellCommand } from '../src/shell-command.ts';
import type { SkillDirectories } from '../src/skill-directories.ts';

const skills = harnessSkillDirectories();

/** The skill files a shell command reads, as the streams' parsers find them */
const skillFilesIn = (command: string, directories: SkillDirectories, cwd?: string) => directories.filesReadBy(ShellCommand.parse(command), cwd);

const skill = '.kiro/skills/serenity-js-screenplay';
const found = [ 'serenity-js-screenplay/SKILL.md' ];

// Each case is either one the recorded streams have, or a guard against a command they don't have, but an agent could
// write. A case is "seen" when at least one of the 960 shell commands of the 146 recorded runs, in the rounds of the
// README's table, uses its construct outside a heredoc's body. The loading the harness has measured so far depends on
// the seen cases only; the guards keep a parser change from breaking a construct before an agent writes it.

describe('ShellCommand', () => {

    it('gives the paths of the files a command prints the contents of, resolved against the directory it runs in', () => {
        expect(ShellCommand.parse('cd .kiro/skills; cat a/SKILL.md ../notes.md; ls b').fileReads('/work')).toEqual([ '/work/.kiro/skills/a/SKILL.md', '/work/.kiro/notes.md' ]);
        expect(ShellCommand.parse('cat a/SKILL.md').fileReads()).toEqual([ 'a/SKILL.md' ]);
    });

    describe('in a list of commands joined by && and ||', () => {

        it.each([
            [ 'after &&',                                 'test -d a && cat a/SKILL.md',                                  [ 'a/SKILL.md' ] ],
            [ 'before ||',                                'cat a/SKILL.md || echo missing',                               [ 'a/SKILL.md' ] ],
            [ 'before || and after &&',                   'cd a && cat SKILL.md || echo missing',                         [ 'a/SKILL.md' ] ],
            [ 'in two lists, the second after a ;',       'cat a/SKILL.md || cat b/SKILL.md; cat c/SKILL.md',             [ 'a/SKILL.md', 'c/SKILL.md' ] ],
            [ 'in two lists, the second after a newline', 'cat a/SKILL.md || cat b/SKILL.md\ncat c/SKILL.md',               [ 'a/SKILL.md', 'c/SKILL.md' ] ],
            [ 'after a line break after &&, and before ||', 'test -d a &&\ncat a/SKILL.md || echo missing',               [ 'a/SKILL.md' ] ],
            [ 'in a subshell, whose || ends with it',     '(cat a/SKILL.md || cat b/SKILL.md) && cat c/SKILL.md',         [ 'a/SKILL.md', 'c/SKILL.md' ] ],
            [ 'after a && that follows a ||, which runs when the first succeeds', 'cat a/SKILL.md || cat b/SKILL.md && cat c/SKILL.md', [ 'a/SKILL.md', 'c/SKILL.md' ] ],
        ])('counts a command that reads %s', (_, command, expected) => {
            expect(ShellCommand.parse(command).fileReads()).toEqual(expected);
        });

        it.each([
            [ 'right after ||',                      'cat a/SKILL.md || cat b/SKILL.md',                         [ 'a/SKILL.md' ] ],
            [ 'after a command that fails',          'test -f missing || cat b/SKILL.md',                        [] ],
            [ 'after a blank line after ||',         'cat a/SKILL.md ||\n\ncat b/SKILL.md',                     [ 'a/SKILL.md' ] ],
            [ 'after a comment line after ||',       'cat a/SKILL.md ||\n# or\ncat b/SKILL.md',                 [ 'a/SKILL.md' ] ],
            [ 'in a pipeline after ||, with a && after it', 'test -f a || cat b/SKILL.md | head && cat c/SKILL.md', [ 'c/SKILL.md' ] ],
            [ 'after &&, in a group after ||',       'test -f a || (test -d b && cat c/SKILL.md); cat d/SKILL.md', [ 'd/SKILL.md' ] ],
            [ 'in a command substitution after ||, after &&', 'test -f a || echo "$(test -d b && cat c/SKILL.md)"', [] ],
            [ 'after || at the end of a line, whose list goes on in the next', 'cat a/SKILL.md ||\ncat b/SKILL.md',  [ 'a/SKILL.md' ] ],
            [ 'after && and then ||, which runs when one of the two before it fails', 'test -d a && cat a/SKILL.md || cat b/SKILL.md', [ 'a/SKILL.md' ] ],
            [ 'in a pipeline after ||',              'cat a/SKILL.md || cat b/SKILL.md | head',                  [ 'a/SKILL.md' ] ],
            [ 'in a subshell after ||',              'cat a/SKILL.md || (cat b/SKILL.md)',                       [ 'a/SKILL.md' ] ],
            [ 'in a command substitution after ||',  'cat a/SKILL.md || echo "$(cat b/SKILL.md)"',               [ 'a/SKILL.md' ] ],
            [ 'after || on a line, not on the next', 'cat a/SKILL.md || cat b/SKILL.md &\ncat c/SKILL.md',      [ 'a/SKILL.md', 'c/SKILL.md' ] ],
        ])("doesn't count a command that reads %s, which only runs when the one before it fails", (_, command, expected) => {
            expect(ShellCommand.parse(command).fileReads()).toEqual(expected);
        });
    });

    describe('in commands like those of the recorded streams', () => {

        it.each([
            [ 'cat .kiro/skills/serenity-js-screenplay/SKILL.md .kiro/skills/serenity-js-screenplay/tasks.md | head', [ 'serenity-js-screenplay/SKILL.md', 'serenity-js-screenplay/tasks.md' ] ],
            [ 'head -50 .claude/skills/serenity-js-writing-tasks/SKILL.md',                                      [ 'serenity-js-writing-tasks/SKILL.md' ] ],
            [ 'tail -n 20 .claude/skills/serenity-js-writing-tasks/SKILL.md',                                    [ 'serenity-js-writing-tasks/SKILL.md' ] ],
            [ "sed -n '1,80p' node_modules/@serenity-js/core/skills/serenity-js-writing-questions/SKILL.md",     [ 'serenity-js-writing-questions/SKILL.md' ] ],
            [ 'cd /runs/x && cat .kiro/skills/serenity-js-screenplay/tasks.md',                                  [ 'serenity-js-screenplay/tasks.md' ] ],
        ])('finds the skill files that %s reads', (command, expected) => {
            expect(skillFilesIn(command, skills)).toEqual(expected);
        });

        it.each([
            'ls .kiro/skills/serenity-js-screenplay/tasks.md',
            "sed -i 's/a/b/' .kiro/skills/serenity-js-screenplay/tasks.md",
            'ls .kiro/skills/serenity-js-screenplay && cat .kiro/skills/*/SKILL.md',
        ])("finds none in %s, which doesn't read the file's contents", command => {
            expect(skillFilesIn(command, skills)).toEqual([]);
        });

        it.each([
            [ 'cd with ;',                       'cd .kiro/skills/serenity-js-screenplay/references; sed -n 20,80p questions.md',            [ 'serenity-js-screenplay/references/questions.md' ] ],
            [ 'cd with &&',                      'cd .kiro/skills/serenity-js-screenplay/references && cat tasks.md',                         [ 'serenity-js-screenplay/references/tasks.md' ] ],
            [ 'an absolute cd',                  'cd /work/runs/x/.kiro/skills && cat serenity-js-screenplay/references/tasks.md',             [ 'serenity-js-screenplay/references/tasks.md' ] ],
            [ 'cd, and then cd again',           'cd .kiro/skills && cd serenity-js-screenplay/references && cat ../SKILL.md',                [ 'serenity-js-screenplay/SKILL.md' ] ],
        ])('resolves the files a command reads after %s against the directory it changed to', (_, command, expected) => {
            expect(skillFilesIn(command, skills)).toEqual(expected);
        });

        it('counts every skill file a reading command names, after a cd too', () => {
            expect(skillFilesIn('cd .kiro/skills && cat serenity-js-screenplay/references/tasks.md serenity-js-screenplay/references/questions.md; sed -n 1,9p serenity-js-screenplay/SKILL.md', skills))
                .toEqual([ 'serenity-js-screenplay/references/tasks.md', 'serenity-js-screenplay/references/questions.md', 'serenity-js-screenplay/SKILL.md' ]);
        });

        it("still finds the files a command reads when it has a quote that never closes, such as an apostrophe in a heredoc's text", () => {
            expect(skillFilesIn("cat > notes.md <<EOF\nit's done\nEOF\ncat .kiro/skills/serenity-js-screenplay/SKILL.md", skills)).toEqual([ 'serenity-js-screenplay/SKILL.md' ]);
        });

        it('finds the files a command reads after a heredoc whose text has apostrophes, which are no quotes', () => {
            expect(skillFilesIn(`cat > notes.md <<'EOF'\nit's done\nEOF\ncat ${ skill }/SKILL.md\necho "that's that"`, skills)).toEqual(found);
        });

        it('finds the files a command reads after a here-string, which starts no heredoc', () => {
            expect(skillFilesIn('cat <<<text\ncat .kiro/skills/serenity-js-screenplay/SKILL.md', skills)).toEqual(found);
        });

        it.each([
            [ 'a file read, with its output redirected',          `cat ${ skill }/SKILL.md > /tmp/skill.md 2>&1 | head`,                 found ],
            [ 'a read after a command run in the background',     `npm test & cat ${ skill }/SKILL.md`,                                found ],
            [ 'a read in a command substitution',                 `notes=$(cat ${ skill }/SKILL.md)`,                                  found ],
            [ 'a read in a command substitution in double quotes', `notes="$(cat ${ skill }/SKILL.md)"; echo "$(sed -n 1,5p ${ skill }/SKILL.md) and \`head ${ skill }/SKILL.md\`"`, [ ...found, ...found, ...found ] ],
            [ 'a line continued with a backslash',                `cat \\\n  ${ skill }/SKILL.md`,                                     found ],
        ])('finds %s', (_, command, expected) => {
            expect(skillFilesIn(command, skills)).toEqual(expected);
        });

        it.each([
            [ 'a glob, after a cd',                      'cd .kiro/skills/serenity-js-screenplay/references; grep -n "Group" *.md; cat *.md' ],
            [ 'a file outside the skills, after a cd',   'cd .kiro/skills/serenity-js-screenplay/references; sed -n 1,60p ../../../../spec/support/serenity.config.ts' ],
        ])('finds none in %s', (_, command) => {
            expect(skillFilesIn(command, skills)).toEqual([]);
        });
    });

    describe("guarding against commands the recorded streams don't have", () => {

        it.each([
            [ 'less .claude/skills/serenity-js-writing-tasks/SKILL.md',                                          [ 'serenity-js-writing-tasks/SKILL.md' ] ],
            [ 'more .claude/skills/serenity-js-writing-tasks/SKILL.md',                                          [ 'serenity-js-writing-tasks/SKILL.md' ] ],
            [ 'bat .claude/skills/serenity-js-writing-tasks/SKILL.md',                                           [ 'serenity-js-writing-tasks/SKILL.md' ] ],
        ])('finds the skill files that %s reads', (command, expected) => {
            expect(skillFilesIn(command, skills)).toEqual(expected);
        });

        it.each([
            'find .kiro/skills -name tasks.md -path "*/serenity-js-screenplay/tasks.md"',
            'test -f .kiro/skills/serenity-js-screenplay/tasks.md && echo yes',
            '[ -e .kiro/skills/serenity-js-screenplay/tasks.md ]',
            'wc -l .kiro/skills/serenity-js-screenplay/tasks.md',
            'echo .kiro/skills/serenity-js-screenplay/tasks.md',
        ])("finds none in %s, which doesn't read the file's contents", command => {
            expect(skillFilesIn(command, skills)).toEqual([]);
        });

        it.each([
            [ 'cd with a newline',               'cd .kiro/skills\ncat serenity-js-screenplay/SKILL.md',                                      [ 'serenity-js-screenplay/SKILL.md' ] ],
            [ 'a quoted directory with a space', 'cd "/work/my runs/.kiro/skills/serenity-js-screenplay"; cat tasks.md',                   [ 'serenity-js-screenplay/tasks.md' ] ],
            [ 'a cd in a subshell, which reverts when it closes', '(cd .kiro/skills/serenity-js-screenplay && cat SKILL.md); cat .kiro/skills/serenity-js-screenplay/references/tasks.md', [ 'serenity-js-screenplay/SKILL.md', 'serenity-js-screenplay/references/tasks.md' ] ],
            [ 'a quoted directory and file',     `cd ".kiro/skills/serenity-js-screenplay" && cat 'references/tasks.md'`,                     [ 'serenity-js-screenplay/references/tasks.md' ] ],
        ])('resolves the files a command reads after %s against the directory it changed to', (_, command, expected) => {
            expect(skillFilesIn(command, skills)).toEqual(expected);
        });

        it('finds the files a command reads between shell comments with apostrophes, which are no quotes', () => {
            expect(skillFilesIn("# Read the skill's instructions\ncat .kiro/skills/serenity-js-screenplay/SKILL.md\n# That's enough", skills)).toEqual(found);
        });

        it('finds the files a command reads after a heredoc that takes tabs off, whose text has apostrophes', () => {
            expect(skillFilesIn(`cat > notes.md <<-EOF\n\tdon't\n\tEOF\ncat ${ skill }/SKILL.md\n# won't`, skills)).toEqual(found);
        });

        it.each([
            [ 'the file of an input redirection',                 `cat < ${ skill }/SKILL.md`,                                          found ],
            [ 'a read in backticks',                              `notes=\`cat ${ skill }/SKILL.md\``,                                   found ],
            [ 'a cd and a read after then, in an if',             'if [ -d .kiro ]; then cd .kiro/skills; cat serenity-js-screenplay/SKILL.md; fi', found ],
            [ 'a read after do, in a loop',                       `for i in 1; do cat ${ skill }/SKILL.md; done`,                     found ],
            [ 'a cd in braces, which is no subshell',             '{ cd .kiro/skills; }; cat serenity-js-screenplay/SKILL.md',         found ],
            [ 'a read with a prefix',                             `sudo cat ${ skill }/SKILL.md; LC_ALL=C command head ${ skill }/SKILL.md`, [ ...found, ...found ] ],
            [ 'a cd with an option',                              'cd -P .kiro/skills && cat serenity-js-screenplay/SKILL.md; cd -- serenity-js-screenplay && cat SKILL.md', [ ...found, ...found ] ],
            [ 'a pushd, until its popd',                          'pushd .kiro/skills && cat serenity-js-screenplay/SKILL.md && popd && cat serenity-js-screenplay/SKILL.md', found ],
            [ 'a directory with an escaped space',                'cd /work/my\\ runs/.kiro/skills && cat serenity-js-screenplay/SKILL.md', found ],
            [ 'an escaped quote in double quotes, which closes nothing', `echo "a \\"quoted\\" word" && cat ${ skill }/SKILL.md`,       found ],
            [ "a Windows path's backslashes, which escape nothing", 'cat .github\\skills\\serenity-js-screenplay\\SKILL.md',            found ],
            [ 'a shift in arithmetic, which starts no heredoc',   `echo $((1<<2))\ncat ${ skill }/SKILL.md`,                           found ],
            [ "sed's -n among other flags, or as --quiet",        `sed -ne 1,5p ${ skill }/SKILL.md; sed --quiet 1,5p ${ skill }/SKILL.md`, [ ...found, ...found ] ],
            [ 'a read in a process substitution',                 `diff <(cat ${ skill }/SKILL.md) /tmp/b`,                             found ],
            [ 'a read after a popd with nothing pushed, which stays', 'cd .kiro/skills && popd; cat serenity-js-screenplay/SKILL.md',   found ],
            [ 'a read after a popd +1, which leaves the directory as it is', 'pushd .kiro && pushd skills && popd +1 && cat serenity-js-screenplay/SKILL.md', found ],
            [ 'a path with doubled slashes',                      'cat .kiro//skills/serenity-js-screenplay//SKILL.md',               found ],
            [ "a Windows path's .., in a cd and in a read",       'cd .kiro\\skills\\serenity-js-screenplay\\references; cd ..; cat SKILL.md; cat references\\..\\SKILL.md', [ ...found, ...found ] ],
            [ 'a cd to a path under ~, $HOME or $PWD',            'cd ~/repo/.kiro/skills && cat serenity-js-screenplay/SKILL.md; cd "$HOME/repo/.kiro/skills" && cat serenity-js-screenplay/SKILL.md; cd /work && cd $PWD/.kiro/skills && cat serenity-js-screenplay/SKILL.md', [ ...found, ...found, ...found ] ],
            [ 'a reader named by its path, after timeout, or with options to a prefix', `/bin/cat ${ skill }/SKILL.md; timeout 5 cat ${ skill }/SKILL.md; env -i cat ${ skill }/SKILL.md; nice -n 5 cat ${ skill }/SKILL.md; sudo -u me cat ${ skill }/SKILL.md; time -p cat ${ skill }/SKILL.md; \\cat ${ skill }/SKILL.md`, Array.from({ length: 7 }, () => found[0]) ],
            [ 'a read after cd -, back to the directory before',  'cd .kiro/skills/serenity-js-screenplay; cd /tmp; cd -; cat SKILL.md', found ],
            [ 'a heredoc after a quoted ((, which is no arithmetic', `echo "((" ; cat <<EOF\nit's\nEOF\ncat ${ skill }/SKILL.md`,      found ],
            [ 'a read after a heredoc with an escaped delimiter', `cat <<\\EOF\ncat ${ skill }/notes.md\nit's\nEOF\ncat ${ skill }/SKILL.md`, found ],
        ])('finds %s', (_, command, expected) => {
            expect(skillFilesIn(command, skills)).toEqual(expected);
        });

        it.each([
            [ "a here-string's value, which is text",            `cat <<< ${ skill }/SKILL.md; cat <<<${ skill }/SKILL.md` ],
            [ 'a file a command writes, with > or >>',            `cat > ${ skill }/SKILL.md <<'EOF'\nnotes\nEOF\nhead -1 /tmp/a >> ${ skill }/SKILL.md` ],
            [ 'a file a command writes, with &>',                 `cat /tmp/a &> ${ skill }/SKILL.md` ],
            [ 'a file a command writes, with > right after a word', `cat /tmp/a.md>${ skill }/SKILL.md` ],
            [ 'a file read after a pushd to a place in its stack, which is no directory', 'cd .kiro/skills && pushd +1 && cat serenity-js-screenplay/SKILL.md' ],
            [ 'a file read relative to a cd in a pipeline, which is a subshell', 'cd .kiro/skills | cat; cat serenity-js-screenplay/SKILL.md' ],
            [ 'a file read relative to a cd in the background, which is a subshell', 'cd .kiro/skills & cat serenity-js-screenplay/SKILL.md' ],
            [ "a file whose name only starts with a skill file's", `cat ${ skill }/SKILL.md.bak ${ skill }/notes.mdx` ],
            [ 'a file of a numbered input redirection, which the command never reads', `cat 3< ${ skill }/SKILL.md` ],
            [ 'a file read relative to a cd in backticks, which is a subshell', 'echo `cd .kiro/skills`; cat serenity-js-screenplay/SKILL.md' ],
            [ 'a file sed changes in place, with its flags combined', `sed -ni 1p ${ skill }/SKILL.md` ],
            [ 'a file the cd leads away from the skills',         'cd .kiro/skills && cd ../.. && cat serenity-js-screenplay/SKILL.md' ],
        ])('finds none in %s', (_, command) => {
            expect(skillFilesIn(command, skills)).toEqual([]);
        });

        // neither agent's shell tool gives a working directory in the recorded streams
        it("resolves against the call's own working directory, where the agent's tool gives one", () => {
            expect(skillFilesIn('cat references/tasks.md', skills, '/work/runs/x/.kiro/skills/serenity-js-screenplay')).toEqual([ 'serenity-js-screenplay/references/tasks.md' ]);
            expect(skillFilesIn('cat references/tasks.md', skills)).toEqual([]);
        });
    });
});

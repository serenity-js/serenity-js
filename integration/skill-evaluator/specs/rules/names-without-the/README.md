---
title: the names of activities and questions leave out "the"
source: '@serenity-js/core/serenity-js-screenplay/references/tasks.md#write-a-task-as-a-function-that-returns-taskwhere'
followsTheProject: file
---

The names of activities and questions leave out "the": `CallBank`, not `CallTheBank`, and `ResultOfLastJob`, not
`ResultOfTheLastJob`. The description keeps it, as in `` the`#actor calls the bank` ``, so the report still reads well.

**When it applies.** The rule applies to every task, interaction and question the change names, including a
question made by transforming another, with `.as()` or `.describedAs()`, and one in a group, as in
`Order.theTotal()`. A name added to a file whose names already have "the" follows the file, and is n/a. A name that
only contains the letters, such as `Theme` or `OtherOrder`, has no "the" in it.

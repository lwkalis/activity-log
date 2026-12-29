# Activity log

A Claude Code mod that adds a side panel showing what Claude is doing, live.

- **Activity:** files read and edited, commands run and other tool calls, newest first, each with its status and how long it took.
- **Totals:** reads, edits, commands and problems since you last cleared the panel.
- **Subagents:** which ones are working, what each is doing now, and the last five to finish.
- **Filters:** All, Files, Commands or Problems, plus Clear.

The panel opens when a session starts. If you close it, type `/activity` to bring it back.

The log stays in your session. The mod makes no network requests and writes no files of its own.

## Install

**Desktop app:** click **+** next to the prompt box, then **Plugins**, then **Add marketplace**. Enter `lwkalis/activity-log`, then choose **Add plugin**.

**Terminal session,** at the prompt:

```
/plugin install activity-log --marketplace lwkalis/activity-log
```

Answer `y` to add the marketplace, then choose a scope.

**Shell:**

```
claude plugin install activity-log --marketplace lwkalis/activity-log
```

## Limits

- The list keeps the latest 200 actions. The totals count everything.
- Agents started by a workflow script are not listed under Subagents.

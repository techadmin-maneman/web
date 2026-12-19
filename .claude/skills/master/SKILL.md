---
name: master
description: One command for the whole planner. Use when the owner types /master, with or without asks, or asks for one session that takes his asks through to open pull requests. Runs /ask with him one question at a time, runs /planner for one yes, starts each pull request's /pr worker as a background Claude Code run in its own worktree, starts it again from HANDOFF.md when it hands over, and tells him only when a pull request is open for review, a worker has a question, or a worker is stuck.
---

# /master: from his asks to open pull requests, in one session

He types `/master` once. Everything that does not need him runs without him: the code reading, the planning, the
building and the hand-overs. He is asked only for what only he can give: what an ask means, a yes to the plan, and
the review of each pull request. Merges and pushes to `main` stay his.

The master stays light so it can run for days. It reads tickets, `PLAN.md`, `HANDOFF.md` Status lines and the
workers script's output, never the code: code reading goes to a subagent or to a worker. Keep each reply to him short.

## 0. Where things stand

Run `node scripts/dev/planner-workers.ts status` and read `docs/planner/PLAN.md` on `origin/main` (`git show`). If
workers are running or waiting on him, go to step 4 first, then come back for any new asks. `wait` tells of each thing
once, so act on what `status` shows as well:

- **ended**, with `question`, `stuck`, `pr-open` or `building`: treat it as step 4's event of that name (`building` is
  **ended**), as an earlier session may not have got to him with it.
- **stopped:** he stopped it, and typing `/master` again is his word to carry on: `launch` it and tell him in one line.

## 1. Asks

The asks are in `$ARGUMENTS`, one a line; if there are none and nothing is running, ask him for them in one line.
For each ask, one at a time:

1. Start a subagent (Agent tool, the default model) with the ask and this brief: follow `.claude/skills/ask/SKILL.md`
   steps 1 and 2, then return the questions it would ask, in its step 3 format, listed ahead of time with which answer
   leads to each follow-up, plus each code fact the questions rest on with its path. Read nothing else.
2. Ask him those questions one at a time, as `/ask` step 3 says. A follow-up the list did not foresee: ask it from the
   facts you hold, or start another subagent to look.
3. Say the meaning back and get his yes. Then write the ticket yourself, as `/ask` steps 4 to 6 say, from the
   subagent's facts and his answers; check its paths with `git ls-files`. Leave out `/ask`'s closing line about
   `/planner`: you run it.

## 2. Plan

When the asks are done, follow `.claude/skills/planner/SKILL.md`. Its step 1.6 code reading goes to a subagent that
returns which tickets touch the same files. Show him the plan and get his yes; on a no, change it and show it again.
Leave out its closing line about `/pr start`: you run that too. Tell him the workers start once the plan's own pull
request has merged. It merges once its checks pass; until then nothing can start, as `/pr start` reads the plan from
`main`. Check with `gh pr view '<plan branch>' --json state` between waits (step 4), and tell him if it is still open
after an hour.

## 3. Start workers

At most two workers run at once, each with its own Claude Code run, so his weekly limit lasts; three only if he asks
(`launch` with `--max 3`). One that has handed over keeps its place.
For each pull request in the plan that has not started and whose Needs first have merged, lowest number first, while
fewer than two run:

1. Follow `/pr start <n>` steps 1 to 5 in `.claude/skills/pr/SKILL.md` (its step 6 is skipped under `/master`).
2. `node scripts/dev/planner-workers.ts launch ../web-pr-<n>`. It runs `/pr` there as a headless Claude Code run
   (Opus 5.5 at its standard context, auto mode, any prompt refused rather than waited on) and logs it to
   `.handoff-logs/`.

If the launch fails because Claude Code refuses the mode or the folder, tell him what it printed and stop starting
workers: never change his settings or permissions yourself.

## 4. Wait, and report only what needs him

Loop on `node scripts/dev/planner-workers.ts wait`, run with a 10-minute Bash timeout (it returns within nine
minutes, often with nothing). It starts a worker again in a fresh session when it hands over, by itself. Each event it returns:

- **pr-open:** tell him in two lines that draft pull request `<address>` is open for his review, what it holds, from
  `PLAN.md`, and that once he marks it ready it merges itself when CI passes and goes to staging. Do not merge it or
  mark it ready.
- **question:** read the question from that worktree's `HANDOFF.md` and ask him, as `/ask` step 3 says. Write his
  answer under Questions for the owner word for word, then `launch` that worktree again.
- **quiet:** the worker is still running but has not touched its `HANDOFF.md` for an hour. Tell him so in one line, with
  the last thing its Progress says. On his word, `stop` it, then `launch` it.
- **stuck** or **ended:** read the last 30 lines of the newest log in its `.handoff-logs/` and the Progress
  in `HANDOFF.md`, and tell him in two lines what stopped and what it needs. Start it again only on his word.

On a wait with no events, check the plan's state and any open worker pull request: when one has merged, run
`/pr done <n>` and start the next pull request its merge allows (step 3). When every pull request in the plan has
merged, tell him so and end. He can stop at any time: `node scripts/dev/planner-workers.ts stop ../web-pr-<n>` for
each running worker, and the next `/master` starts them again. Ending this session does not stop them: say so if he
asks to close it while any run.

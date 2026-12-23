---
name: implement-task
description: Implements one task or subtask of a HYPERION action plan (IDs like P02.T5, P05.T1.a, R04.T3.c, W01.T4.a, G02.T4.c or P14.T54.b.l, plans under docs/agent/plans/) end to end. It gathers the task, the design notes it cites and the brainstorm sections it touches, builds the task under the project rules, validates, reviews, and records deviations in the plan's records (its Risks, or the task's record file once the plan is split). Use whenever the user asks to implement, start, continue or finish a plan task, a milestone step or "the next task", even if they give only the ID.
argument-hint: "<task-id> [--feature <plan-set>]"
---

# Implementing an action-plan task

Action plans live in `docs/agent/plans/<feature>/NN-*.md`. Each plan set has a roadmap
`README.md` with its conventions, and names a brainstorm that is the specification. A plan says
how to build, never what: where plan and brainstorm disagree, the brainstorm wins until the owner
(the user, who rules on the specification) revises it.

Task: `$ARGUMENTS`. If no ID was given, run `--list` (below), find the first task whose
prerequisites exist in the code and whose own Provides do not, and confirm the choice with the
user before starting.

Copy this checklist into your reply and keep it current:

```
Task <id>:
- [ ] 1. Load the task
- [ ] 2. Check prerequisites
- [ ] 3. Settle open questions
- [ ] 4. Build with tests
- [ ] 5. Validate
- [ ] 6. Review
- [ ] 7. Record as built
- [ ] 8. Report
```

## 1. Load the task

Plans are long. Run the extractor from the repository root instead of paging through them. It prints
the plan header, the ordering notes, the task (with its phase intro, and for a subtask the parent
intro and the paragraphs shared by all subtasks; a sub-subtask such as P14.T54.b.l, a bullet nested
in its subtask's entry, comes inside its subtask's own text, without its siblings'), the design
notes the task cites, and the other lines in the plan set that mention the task. `--context` adds
the plan's Generator version and Risks sections and, in a split plan, the task's record files. It
works from headings and labels, so if a section looks cut short, read the plan around the lines it
names:

```bash
python3 .claude/skills/implement-task/scripts/plan_task.py P02.T5.a --context     # the task in context
python3 .claude/skills/implement-task/scripts/plan_task.py P02.T5.a --acceptance  # acceptance criteria and commands
python3 .claude/skills/implement-task/scripts/plan_task.py P02.T5.a --records     # its records as built, and its record file
python3 .claude/skills/implement-task/scripts/plan_task.py --list P02             # IDs and titles; [commit], [records]
```

A plan's as-built records are either inline, as bullets of its **Risks and open points**, or
split, one file per task under `<plan-dir>/<plan-stem>/records/` (the roadmap's "Records as
built"). The extractor reads both alike.

Plan numbers repeat across plan sets, and the ID's prefix picks the set: `P` for
`galaxy-generation`, `R` for `rendering-and-planets`, `G` for `game-simulation`, `W` for
`startup-and-main-window`. For any other set, add `--feature <plan-set>` to every call, and pass it
on to `validate` and `review-changes`.

Then read:

- The plan set's roadmap `README.md`, once per session: code shape, generator version, tests,
  figures.
- The plan's **Provides** and **Consumes** entries for what this task builds or uses. Later plans
  grep for the names in Provides.
- The brainstorm sections that the plan header lists and this task touches, and no others. Find
  them with `grep -n '^#' <brainstorm>` rather than reading the whole brainstorm.
- The plan's **Risks and open points** and the records of this task and of the tasks it builds
  on: `--context` prints Risks and the task's record files, `--records <ID>` any task's, with the
  other records that name it. They say where the code differs from the plan text.
- The "Mentioned elsewhere" lines. Later tasks and plans that check or consume this task's output
  tell you what it must not break.

## 2. Check prerequisites

The ordering notes say which tasks come first. Confirm that each prerequisite exists **in the
code**: grep for the types and functions its Provides names. A commit message is not proof. If a
prerequisite is missing, stop and name the task it belongs to. Don't build a stand-in, because
stand-ins outlive their tasks.

Run `git status`. If there are unrelated uncommitted changes, mention them and keep your edits
apart from them.

If the task is its plan's reconcile task (one that adjusts the plan's Consumes to the code as
built, such as galaxy-generation's P03.T1), or the first task of a plan the roadmap says must be
re-validated when its turn comes and whose Risks section has no "Re-validated at" record, run the
`revalidate-plan` skill first. Then carry on here with the corrected plan.

## 3. Settle open questions before writing code

Unclear points come in two kinds, and they are handled differently:

- **Specification and UX rulings** are the owner's call. These cover what the game simulates or
  shows, brainstorm content, UX guide additions, and anything a plan marks "needs the owner's
  confirmation". Ask the user. The exception is a plan that says how to proceed without waiting
  (for example "put those edits in a commit of their own"): follow it, and flag it in the report.
- **Technical trade-offs** are yours to decide and record: algorithms, data structures,
  performance against simplicity, how to meet an acceptance criterion the plan got slightly wrong.
  Put the reasoning where the next implementer will see it, in a doc comment or in step 7.

The brainstorm's numbers are rounded. When a figure becomes code, re-check it against the source
the brainstorm cites and put the citation in the doc comment. For more than a couple of figures,
hand the list to the `science-checker` agent. Where the source disagrees with the brainstorm beyond
rounding, that is a specification question: give the owner both values rather than silently
choosing one.

## 4. Build with tests

`.claude/rules/rust-dev.md` and `.claude/rules/typescript-dev.md` bind every task. They load with
matching files, and they override habits from other codebases. In addition:

- Build the files, names and tests the task lists. Keep the names in Provides. If one must change,
  record why in step 7.
- **Simulation code** (`crates/hyperion-sim`, `crates/hyperion-base`,
  `crates/hyperion-surface`, `crates/hyperion-testkit`, `crates/hyperion-game`,
  `crates/hyperion-ecs`): load the `sim-determinism` skill before writing generators, random draws,
  play, the store, or anything a golden file pins.
- **Operator-facing UI** (`apps/hyperion/src/renderer`): load the `console-ux` skill before writing
  components, CSS, displayed strings or value formatting.
- Both skills are gated by `paths`, so they may not be offered until you touch matching files. If
  one isn't offered yet, read `.claude/skills/<name>/SKILL.md` directly.
- Write the task's tests with the code. Iterate with the narrowest command:
  `cargo test -p <crate> <filter>`, or `pnpm --filter hyperion exec vitest run <path>`.
- Stay inside the task. Work that belongs to a later task or plan waits for it, even when it is
  convenient now. The roadmap wants each task to leave `just ci` green on its own: the task's gate
  is `just smart-ci`, and integration runs the full `just ci`.

## 5. Validate

Invoke the `validate` skill with the task ID. It runs in its own context, picks the checks for
the changed files, runs the task's acceptance commands and the gate, and returns a verdict with
excerpts of any failures. The gate is `just smart-ci`: the steps of `just ci` that the change
reaches, chosen from its diff against the integration branch (`just smart-ci --plan` shows them
and why), with `just test-render` where a shader, the engine or the smoke harness changed. A
`just ci` in the acceptance criteria is met by it; the full `just ci` is integration's, run when
the task is integrated. smart-ci runs the tests, in any crate, that reach the changed code; when
the task changes what other crates use (a public item's name or signature), run
`just smart-ci --dependents`, so that their Clippy runs too.

The verdict:

- **PASS** or **PASS WITH SKIPS**: go on, and name the skipped checks in the report.
- **FAIL**: fix the cause and validate again.
- **INCOMPLETE**: resolve the cause if you can (wrong arguments, a tooling error you can work
  around by checking the task by hand), otherwise report it. Don't loop on it.

Whatever the verdict:

- Never weaken a test, threshold, tolerance or lint to get to green. That includes widening a
  bracket the plan states and explaining it only in a code comment. If the plan's number is wrong,
  it is either a technical correction (record it in step 7) or a specification question (ask the
  user, as in step 3). Either way it appears in the report.
- Some acceptance steps say "check by hand once, do not commit", such as confirming that a lint
  fires. Do them, revert the temporary edit, and report the result.
- A benchmark target the task names is a finding, not a failure. Report the measurement.

## 6. Review

Invoke the `review-changes` skill with the task ID. It sends the diff to the specialist reviewers
in parallel and returns verified findings: Rust and TypeScript rules, determinism, UX guide, plan
conformance, physical accuracy. Fix every must-fix. Fix every should-fix too, unless you have a
reason, which goes in the report. Validate again after fixing.

## 7. Record as built

The plan's records are what the next task reads. Record what was built differently, in the style
the records already use. In galaxy-generation, plan 01 uses `**Deviations in T<n>, as built.**`
bullets and plan 02 numbered items tagged with the task, such as `**R11. D4 re-checked
(P02.T4).**`. If the plan has no such records yet, use the first form. Name the task in the bold
title, by its full ID (`**Deviations in P14.T53.b, as built (…).**`), and a deferred finding in
its first sentence (`**Deferred findings (2026-10-13 rule)**, from P14.T53.b:`): the split files
a record by the task its title, or else its first sentence, names. Where it goes:

- **A split plan** (it has `<plan-dir>/<plan-stem>/records/`, and its Risks section opens with a
  `Task records as built:` line): at the end of the task's record file, which
  `plan_task.py <ID> --records` names (`<KEY>.md`, KEY the ID cut to one subtask letter, so
  P14.T54.b.i writes in P14.T54.b's). If the task has no file yet, append the record at the end of
  the plan's Risks and run
  `python3 -I .claude/skills/implement-task/scripts/plan_split.py <plan> --write`: it moves the
  record into a new file with its header, adds the `Records:` line to the task's entry, and checks
  that nothing else changed. `--check` writes nothing and says whether a record is still in Risks
  to be filed. The run moves every bullet of Risks that names one task, so read its `kept` and
  `moved` lines: a bullet that names a task but must stay (an open point it raised) is kept with
  `--keep '<its first words>'`, which gives the bullet a keep mark, a last line
  `<!-- plan-split: keep -->` indented as the bullet's text, so that every later run keeps it too;
  and a bullet the rule leaves in Risks or files elsewhere is filed with
  `--assign '<its first words>=<ID>'`, which gives it a file mark,
  `<!-- plan-split: file under <ID> -->`, that moves with it. `--verify <rev>` reads both marks
  back, so it needs no flags.
- **An inline plan**: at the end of the plan's **Risks and open points**.
- In either layout, an open point, or a finding or ruling that binds several tasks or the whole
  plan, goes in Risks.

Keep entries terse and factual, each deviation with its reason. Cover renamed or added public
items, changed files or acceptance commands, and discoveries that affect later tasks. The
plan-conformance reviewer's output lists candidates. Don't rewrite the task text itself, except
through `revalidate-plan` (step 2). If nothing deviated, add nothing.

If the task changed generated output, check that the plan's **Generator version** section still
holds.

## 8. Report

Tell the user briefly:

- What exists now (files, public items) and the validation result, naming anything skipped and
  why, such as an AArch64 run, which nothing here can make.
- The decisions you made (step 3) and the deviations you recorded (step 7).
- What waits on the owner: confirmation items and open questions.
- A commit message, or the commit itself if the user asked for commits. Make one commit per task
  with a [Conventional Commits](https://www.conventionalcommits.org/) subject whose description
  starts with the task ID, such as `feat(galaxy): P02.T5.a Galaxy parameter draws` or
  `docs(plans): R06 Re-validate against the code`, so that `--list` can mark it. Use the usual types
  (`feat`, `fix`, `docs`, `test`, `refactor`, `perf`, `build`, `ci`, `chore`) and a short area as the
  scope. When a plan asks for owner-confirmation edits in their own commit, keep
  them there.
- The tasks this one unblocks, from the ordering notes.

When you run several tasks in sequence, finish all eight steps for one task before you start the
next.

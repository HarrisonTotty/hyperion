#!/usr/bin/env python3
"""Tests for plan_task.py's task markers and acceptance lists:
`python3 -B .claude/skills/implement-task/scripts/test_plan_task.py`.

Standard library only. The fixture tests build a small plan in a temporary directory; the last
class reads the repository's own plans under docs/agent/plans/.
"""

from __future__ import annotations

import contextlib
import io
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))

import plan_task as pt  # noqa: E402  (the script's directory is put on the path first)

PLAN = """\
# R06 The sky

## Tasks

### R06.T8 The census

- **R06.T8.a Query and plan.** `SkyQuery` and `census_plan`. Acceptance:
  `cargo test -p hyperion-sim sky::census::query`.

  Files: `sky/census/query.rs`.

- **R06.T8.g Census cost: a bound star by star (new; after T8.f, T8.m, P11.T16 and
  P11.T17.c).** Its landing leaves the server's sky off by default.

  Files: `sky/census/cell.rs`.

- **R06.T8.h The visibility caps' safety with the illumination (new; test only; after T11.d;
  before the default switch serves eye-only skies by visibility; decided 2026-10-08,
  `decision-r06-t11d-first-sky.md` §4).** T7.b's safety test.

  Files: `sky/census/cache.rs`.

Files: `sky/census/{mod,query,cell,cache}.rs`. Bench: `sky/census_near_sun`.

### R06.T9 The band

**R06.T9.a One line.** The band.

- **R07.T16.i's follow-up: labels inside the picture.** A note that names its task.

- **R06.T9.b A title that never closes
  on the next line

  nor after a blank line.**

- **R06.T9.c A title cut by a bullet
  - **nested.** Body.

- **R06.T9.d A title past the wrap limit
  one
  two
  three
  four.** Body.

## Risks and open points

- **R06.T8.g's slow test, as built (lane `sky`, 2026-10-09; no output
  moves).** Body.
- **R06.T8.h, as built (2026-10-09; for
  "main").** Body.
  - **R06.T8.g's nested record** (indented, so never a marker).
"""

WRAPPED_G = "Census cost: a bound star by star (new; after T8.f, T8.m, P11.T16 and P11.T17.c)"
WRAPPED_H = (
    "The visibility caps' safety with the illumination (new; test only; after T11.d; before the "
    "default switch serves eye-only skies by visibility; decided 2026-10-08, "
    "`decision-r06-t11d-first-sky.md` §4)"
)


def fixture_markers() -> tuple[list[str], list[pt.Marker]]:
    lines = PLAN.splitlines()
    return lines, pt.markers(lines)


class Markers(unittest.TestCase):
    def test_single_line_markers_keep_their_titles(self) -> None:
        _, found = fixture_markers()
        titles = {(m.task_id, m.title, m.level) for m in found}
        self.assertIn(("R06.T8", "The census", 3), titles)
        self.assertIn(("R06.T8.a", "Query and plan", 7), titles)
        self.assertIn(("R06.T9.a", "One line", 7), titles)
        # A one-line `ID's …` bullet was a marker before wrapped titles were read, and stays one.
        self.assertIn(("R07.T16.i", "'s follow-up: labels inside the picture", 7), titles)

    def test_a_wrapped_title_is_found_and_joined(self) -> None:
        lines, found = fixture_markers()
        by_id = {m.task_id: m for m in found}
        self.assertEqual(by_id["R06.T8.g"].title, WRAPPED_G)
        self.assertTrue(lines[by_id["R06.T8.g"].line].startswith("- **R06.T8.g Census cost"))
        self.assertEqual(by_id["R06.T8.g"].level, 7)

    def test_a_title_wrapped_over_three_lines_is_found(self) -> None:
        _, found = fixture_markers()
        self.assertEqual({m.task_id: m.title for m in found}["R06.T8.h"], WRAPPED_H)

    def test_only_titles_that_close_within_their_paragraph_count(self) -> None:
        _, found = fixture_markers()
        ids = {m.task_id for m in found}
        self.assertNotIn("R06.T9.b", ids)  # a blank line comes before the bold closes
        self.assertNotIn("R06.T9.c", ids)  # a bullet comes before the bold closes
        self.assertNotIn("R06.T9.d", ids)  # it closes past WRAP_LINES

    def test_wrapped_records_and_nested_bullets_are_not_tasks(self) -> None:
        _, found = fixture_markers()
        self.assertEqual(
            [m.task_id for m in found],
            ["R06.T8", "R06.T8.a", "R06.T8.g", "R06.T8.h", "R06.T9", "R06.T9.a", "R07.T16.i"],
        )

    def test_a_task_before_a_wrapped_one_ends_at_it(self) -> None:
        lines, found = fixture_markers()
        by_id = {m.task_id: m for m in found}
        self.assertEqual(pt.section_end(lines, by_id["R06.T8.a"], found), by_id["R06.T8.g"].line)

    def test_the_parent_keeps_its_paragraph_at_the_margin(self) -> None:
        lines, found = fixture_markers()
        parent = next(m for m in found if m.task_id == "R06.T8")
        _, children, own, shared = pt.subtasks(lines, found, parent)
        self.assertEqual([c.task_id for c in children], ["R06.T8.a", "R06.T8.g", "R06.T8.h"])
        margin = "Files: `sky/census/{mod,query,cell,cache}.rs`. Bench: `sky/census_near_sun`."
        self.assertEqual(["\n".join(lines[a:b]) for a, b in shared], [margin])
        self.assertEqual(lines[own["R06.T8.h"][-1][0]], "  Files: `sky/census/cache.rs`.")

    def test_an_indented_label_no_earlier_subtask_uses_is_still_shared(self) -> None:
        # P14.T6's form: the last subtask's indented `- _Accept:_` binds every subtask.
        lines = [
            "### P14.T6 Spacing",
            "",
            "- **P14.T6.a The floor.** Body.",
            "- **P14.T6.b The redraw.** Body.",
            "  - _Accept:_ `cargo test -p hyperion-sim planetary::placement::spacing`.",
        ]
        found = pt.markers(lines)
        _, _, _, shared = pt.subtasks(lines, found, found[0])
        self.assertEqual(shared, [(4, 5)])


class Listing(unittest.TestCase):
    def test_list_marks_a_wrapped_task_with_a_commit(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            plans = root / "docs" / "agent" / "plans" / "rendering-and-planets"
            plans.mkdir(parents=True)
            (plans / "06-the-sky.md").write_text(PLAN, encoding="utf-8")
            log = "feat(server): R06.T8.g Census cost\nfeat(sim): R06.T8.a Query and plan\n"
            out = io.StringIO()
            with mock.patch.object(pt, "commit_subjects", return_value=log), contextlib.redirect_stdout(out):
                pt.show_list(root, "R06", None)
            listing = out.getvalue().splitlines()
        # Both have records: the Risks bullets that assign_records() files under them.
        self.assertIn(f"  R06.T8.g  {WRAPPED_G}  [commit]  [records]", listing)
        self.assertIn(f"  R06.T8.h  {WRAPPED_H}  [records]", listing)  # no commit names it: unbuilt
        self.assertIn("  R06.T9.a  One line", listing)  # no records, no commit
        self.assertEqual(sum(line.split()[:1] == ["R06.T8.g"] for line in listing), 1)

    def test_load_finds_a_wrapped_task(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            plans = root / "docs" / "agent" / "plans" / "rendering-and-planets"
            plans.mkdir(parents=True)
            (plans / "06-the-sky.md").write_text(PLAN, encoding="utf-8")
            _, _, _, target = pt.load(root, "R06.T8.h", None)
        self.assertEqual(target.title, WRAPPED_H)


# Each form of acceptance list the plans use: R08.T1's margin lead-in with a blank line before its
# list, R06.T8.g's indented one with a command wrapped back to the margin, R05.T12.e's nested
# `- Acceptance:` bullet, P14.T14's `- _Accept:_` and P11.T17.a's `- **Acceptance.**`.
ACCEPT_PLAN = """\
# R08 Atmospheres

## Tasks

### R08.T1 The asks

Files: `plan 14`. Acceptance:

- `npx prettier --check plan.md` passes;
- the tasks appear, with their tests and
  sources;

- a loose item after a blank line, `just loose`.

The closing paragraph, `just after-the-list`.

### R08.T2 The census

- **R08.T2.a A bound.** Body.

  Files: `cell.rs`. Acceptance:
  - `cargo test -p hyperion-sim --lib -- sky::census`;
  - `just test-slow first_test
second_test`;
  - `just ci`.

  No generator bump, `just after-the-list`.

- **R08.T2.b Nested.** Body.
  - **Acceptance:**
    - `pnpm test`;
    - by hand, recorded:
      - the timing.
  - Suggested subject: `just sibling`.

- **R08.T2.c Italic.** Body.
  - _Accept:_
    - `just gpu-replay-check`.
- **R08.T2.d Full stop.** Body.
  - **Acceptance.**
    - `just fit-check`.

### R08.T3 Inline

Acceptance: `just inline`.
- `just apart`.

Acceptance:

### R08.T4 A heading ends the list
"""


def accept_fixture() -> tuple[list[str], list[pt.Marker]]:
    lines = ACCEPT_PLAN.splitlines()
    return lines, pt.markers(lines)


def criteria_of(task_id: str) -> list[str]:
    """The acceptance paragraphs `--acceptance` prints for a task of ACCEPT_PLAN, in order."""
    lines, found = accept_fixture()
    target = next(m for m in found if m.task_id == task_id)
    groups = pt.acceptance_groups(lines, found, target)
    return [p for _, paras in groups for p in paras if pt.ACCEPT_RE.search(p)]


def acceptance_output(task_id: str) -> str:
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        plans = root / "docs" / "agent" / "plans" / "rendering-and-planets"
        plans.mkdir(parents=True)
        (plans / "08-atmospheres.md").write_text(ACCEPT_PLAN, encoding="utf-8")
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            pt.show_acceptance(root, task_id, None)
    return out.getvalue()


def quoted_commands(output: str) -> list[str]:
    section = output.split("## Commands quoted in the acceptance criteria\n", 1)
    return [line[3:].split("`")[0] for line in section[1].splitlines() if line.startswith("- `")] if len(section) > 1 else []


class AcceptanceLists(unittest.TestCase):
    def test_the_lead_in_forms(self) -> None:
        for line in (
            "Files: `cell.rs`. Acceptance:",
            "  Acceptance:",
            "- Acceptance:",
            "  - **Acceptance:**",
            "  - **Acceptance.**",
            "- _Accept:_",
            "  - **Acceptance as built:**",
            "  - **Acceptance as run.**",
            "Acceptance for T5.b and T5.c:",
        ):
            self.assertIsNotNone(pt.LEAD_IN_RE.search(line), line)
        for line in (
            "Acceptance: `just ci`.",
            "- **Acceptance:** `pnpm test`.",
            "the owner's Acceptance.",
            "and this prints nothing:",
            "Unacceptable:",
        ):
            self.assertIsNone(pt.LEAD_IN_RE.search(line), line)

    def test_a_margin_lead_in_keeps_its_list_across_blank_lines(self) -> None:
        self.assertEqual(
            criteria_of("R08.T1"),
            [
                "Files: `plan 14`. Acceptance:\n\n- `npx prettier --check plan.md` passes;\n"
                "- the tasks appear, with their tests and\n  sources;\n\n"
                "- a loose item after a blank line, `just loose`."
            ],
        )

    def test_an_indented_lead_in_keeps_its_list_and_a_command_wrapped_to_the_margin(self) -> None:
        [lead_in] = criteria_of("R08.T2.a")
        self.assertTrue(lead_in.startswith("  Files: `cell.rs`. Acceptance:\n  - `cargo test"))
        self.assertTrue(lead_in.endswith("  - `just ci`."))
        self.assertEqual(
            quoted_commands(acceptance_output("R08.T2.a")),
            ["cargo test -p hyperion-sim --lib -- sky::census", "just test-slow first_test second_test", "just ci"],
        )

    def test_a_bullet_lead_in_keeps_only_the_bullets_nested_under_it(self) -> None:
        [lead_in] = criteria_of("R08.T2.b")
        self.assertEqual(
            lead_in,
            "  - **Acceptance:**\n    - `pnpm test`;\n    - by hand, recorded:\n      - the timing.",
        )
        output = acceptance_output("R08.T2.b")
        self.assertEqual(quoted_commands(output), ["pnpm test"])
        self.assertIn("## Contains manual steps", output)

    def test_the_italic_and_full_stop_markers(self) -> None:
        self.assertEqual(criteria_of("R08.T2.c"), ["  - _Accept:_\n    - `just gpu-replay-check`."])
        self.assertEqual(criteria_of("R08.T2.d"), ["  - **Acceptance.**\n    - `just fit-check`."])

    def test_the_parent_prints_each_subtasks_list_once(self) -> None:
        commands = quoted_commands(acceptance_output("R08.T2"))
        self.assertEqual(len(commands), len(set(commands)))
        self.assertIn("just test-slow first_test second_test", commands)
        self.assertIn("just fit-check", commands)
        self.assertNotIn("just sibling", commands)
        self.assertNotIn("just after-the-list", commands)

    def test_a_lead_in_with_its_criterion_inline_keeps_the_bullets_apart(self) -> None:
        self.assertEqual(criteria_of("R08.T3"), ["Acceptance: `just inline`.", "Acceptance:"])
        self.assertEqual(quoted_commands(acceptance_output("R08.T3")), ["just inline"])

    def test_the_list_ends_at_a_task_a_heading_a_paragraph_or_a_gap(self) -> None:
        lines = [
            "Acceptance:",  # 0
            "- `just one`;",  # 1
            "- **R08.T9.b Next.** Body.",  # 2: a task marker
            "",
            "Acceptance:",  # 4
            "",
            "### A heading",  # 6
            "",
            "Acceptance:",  # 8
            "",
            "Text.",  # 10
        ]
        spans = pt.paragraph_spans(lines, 0, len(lines))
        self.assertEqual(spans, [(0, 1), (1, 2), (2, 3), (4, 5), (6, 7), (8, 9), (10, 11)])
        self.assertEqual(pt.with_lists(lines, spans, {2}), [(0, 2), (2, 3), (4, 5), (6, 7), (8, 9), (10, 11)])
        # A span the caller left out (a paragraph shared by all subtasks) ends the list too.
        self.assertEqual(pt.with_lists(lines, [(0, 1), (2, 3)], set()), [(0, 1), (2, 3)])

    def test_a_list_at_the_lead_ins_indent_ends_at_a_shallower_bullet(self) -> None:
        lines = ["  Acceptance:", "  - `just one`;", "    - nested;", "- `just out`."]
        spans = pt.paragraph_spans(lines, 0, len(lines))
        self.assertEqual(pt.with_lists(lines, spans, set()), [(0, 3), (3, 4)])


# Sub-subtasks as the plans head them: P14.T54.b's, nested two levels under its subtask's bullet
# (under its `_The split_` item) with a title that wraps, and P10.T3.d's, nested one level. The
# subtask's own items carry labels nested under its bullets (`_Tests:_` under `_It adds_`), and Risks
# holds nested records that name sub-subtasks.
NESTED_PLAN = """\
# Plan 14

## Tasks

#### P14.T54 The batches

The batches' intro.

- **P14.T54.a The 22 → 23 batch.** Its body.
  - _Riders_ board.
- **P14.T54.b The 23 → 24 batch.** As T54.a.
  - _It adds_ the members.

    _Tests:_
    - Mercury's albedo.
  - _The split_ (decision-x). Twelve subtasks:
    - **P14.T54.b.a The vertical structure** (B1).
      - The member converts. Acceptance: `just a-check`.
    - **P14.T54.b.c The modifiers, the header's parts and the palette's FeO_T, `ferric` and
      `tholin`** (B1; after P14.T54.b.a).
      - Its body.
    - **P14.T54.b.l The bump** (B4, alone).
      - It deletes every hold. Acceptance: `just l-check`.
    - **P14.T99.b.a Another subtask's ID** (no marker here).

### P10.T3 Which debris

- **P10.T3.c Dwarfs.** Body.
- **P10.T3.d The discrete share.** Split in two; both parts' records are T3.d's.
  - **P10.T3.d.a The share, pure.** `discrete_share`. Acceptance: `just da-check`.
  - **P10.T3.d.b The share stored.** The one call.

  Back at the subtask's items, the last one's: a closing note.

  Files: `global_list/share.rs`.

- **P10.T3.e The tail.** After the split subtask, as P14.T51.h follows P14.T51.g.

## Risks and open points

- **P14.T54.b as built (lane `x`).** Body.
  - **P14.T54.b.i's record** (nested, so never a marker).
  - **P14.T54.b.i as built** (nested under a record, so never a marker).
- **P14.T54.b.l's follow-up.** The bump's record, for T54.b.l.
"""


def nested_fixture() -> tuple[list[str], list[pt.Marker]]:
    lines = NESTED_PLAN.splitlines()
    return lines, pt.markers(lines)


def run_on(text: str, fn, *args) -> str:
    """fn's output on a repository holding `text` as galaxy plan 14."""
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        plans = root / "docs" / "agent" / "plans" / "galaxy-generation"
        plans.mkdir(parents=True)
        (plans / "14-planetary-systems.md").write_text(text, encoding="utf-8")
        (plans / "10-global-list-streams.md").write_text(text, encoding="utf-8")
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            fn(root, *args)
    return out.getvalue()


class SubSubtasks(unittest.TestCase):
    def test_ids_with_a_second_letter_are_task_ids(self) -> None:
        for task_id in ("P14.T54.b.l", "P10.T3.d.a", "R09.T7.g.aa"):
            self.assertIsNotNone(pt.ID_RE.fullmatch(task_id), task_id)
        self.assertIsNone(pt.ID_RE.fullmatch("P14.T54.b.l.a"))
        self.assertEqual(pt.normalise_id("p14.T54.B.L"), "P14.T54.b.l")

    def test_nested_bullets_are_markers_inside_their_own_subtask_only(self) -> None:
        lines, found = nested_fixture()
        tasks = pt.task_markers(lines, found)
        self.assertEqual(
            [(m.task_id, m.level) for m in tasks],
            [("P14.T54", 4), ("P14.T54.a", 7), ("P14.T54.b", 7), ("P14.T54.b.a", pt.NESTED), ("P14.T54.b.c", pt.NESTED),
             ("P14.T54.b.l", pt.NESTED), ("P10.T3", 3), ("P10.T3.c", 7), ("P10.T3.d", 7), ("P10.T3.d.a", pt.NESTED),
             ("P10.T3.d.b", pt.NESTED), ("P10.T3.e", 7)],
        )
        by_id = {m.task_id: m for m in found}
        self.assertEqual(by_id["P14.T54.b.c"].title, "The modifiers, the header's parts and the palette's FeO_T, `ferric` and `tholin`")
        self.assertEqual(by_id["P10.T3.d.a"].title, "The share, pure")
        # A nested record is never a marker, whether its ID is followed by "'s" or it sits in Risks.
        nested_records = [i for i, line in enumerate(lines) if line.startswith("  - **P14.T54.b.i")]
        self.assertEqual(len(nested_records), 2)
        self.assertFalse({m.line for m in found} & set(nested_records))

    def test_a_nested_section_ends_at_its_sibling_or_back_at_its_indent(self) -> None:
        lines, found = nested_fixture()
        by_id = {m.task_id: m for m in reversed(found)}  # the first of each ID, the Tasks section's
        self.assertEqual(pt.section_end(lines, by_id["P14.T54.b.a"], found), by_id["P14.T54.b.c"].line)
        end = pt.section_end(lines, by_id["P10.T3.d.b"], found)
        self.assertEqual(lines[end], "  Back at the subtask's items, the last one's: a closing note.")  # after a blank
        self.assertEqual(pt.section_end(lines, by_id["P14.T54.b"], found), lines.index("### P10.T3 Which debris"))

    def test_a_sub_subtasks_text_is_its_own_inside_its_subtasks_without_its_siblings(self) -> None:
        out = run_on(NESTED_PLAN, pt.show_task, "P14.T54.b.l", None, True)
        task = out.split("## Task\n", 1)[1].split("\n## ", 1)[0]
        self.assertTrue(out.startswith("# P14.T54.b.l The bump\n"))
        for text in ("The batches' intro.", "- **P14.T54.b The 23 → 24 batch.** As T54.a.", "    _Tests:_",
                     "  - _The split_ (decision-x). Twelve subtasks:", "    - **P14.T54.b.l The bump** (B4, alone).",
                     "      - It deletes every hold.", "    - **P14.T99.b.a Another subtask's ID** (no marker here)."):
            self.assertIn(text, task)
        for text in ("P14.T54.a The 22", "P14.T54.b.a The vertical", "The member converts", "P14.T54.b.c", "Its body."):
            self.assertNotIn(text, task)
        self.assertEqual(task.count("[…]"), 2)  # T54.a before the subtask, b.a and b.c before the bump

    def test_a_label_nested_under_a_subtasks_bullet_is_not_shared_by_the_task(self) -> None:
        lines, found = nested_fixture()
        parent = next(m for m in found if m.task_id == "P14.T54")
        _, children, own, shared = pt.subtasks(lines, found, parent)
        self.assertEqual([c.task_id for c in children], ["P14.T54.a", "P14.T54.b"])  # not the sub-subtasks
        self.assertEqual(shared, [])
        self.assertIn(lines.index("    _Tests:_"), [a for a, _ in own["P14.T54.b"]])
        self.assertNotIn("[Shared by all subtasks", run_on(NESTED_PLAN, pt.show_task, "P14.T54.a", None))

    def test_the_acceptance_of_a_sub_subtask(self) -> None:
        out = run_on(NESTED_PLAN, pt.show_acceptance, "P14.T54.b.l", None)
        self.assertIn("[P14.T54.b.l]\n- It deletes every hold. Acceptance: `just l-check`.\n", out)
        self.assertEqual(quoted_commands(out), ["just l-check"])
        # The Risks bullets naming it, or its subtask as a whole, are its as-built corrections.
        self.assertIn("**P14.T54.b.l's follow-up.**", out)
        self.assertIn("**P14.T54.b as built (lane `x`).**", out)
        self.assertEqual(quoted_commands(run_on(NESTED_PLAN, pt.show_acceptance, "P10.T3.d.a", None)), ["just da-check"])
        self.assertEqual(quoted_commands(run_on(NESTED_PLAN, pt.show_acceptance, "P14.T54.b", None)),
                         ["just a-check", "just l-check"])

    def test_sub_subtasks_divide_their_subtask_as_subtasks_divide_a_task(self) -> None:
        # The last keeps what follows it (P14.T51.g.b's "the rest of this entry"), but for a labelled
        # paragraph whose label no earlier one uses, which binds them all.
        def task_of(task_id: str) -> str:
            return run_on(NESTED_PLAN, pt.show_task, task_id, None).split("## Task\n", 1)[1].split("\n## ", 1)[0]

        first, last = task_of("P10.T3.d.a"), task_of("P10.T3.d.b")
        for task in (first, last):
            self.assertIn("Split in two; both parts' records are T3.d's.", task)
            self.assertIn("[Shared by all sub-subtasks of P10.T3.d]\n\n  Files: `global_list/share.rs`.", task)
            self.assertNotIn("Dwarfs.", task)
            self.assertNotIn("The tail.", task)
        self.assertNotIn("The one call.", first)
        self.assertNotIn("a closing note", first)
        self.assertIn("  - **P10.T3.d.b The share stored.** The one call.\n\n  Back at the subtask's items, the last one's", last)
        self.assertNotIn("discrete_share", last)

    def test_its_records_are_its_subtasks(self) -> None:
        out = run_on(NESTED_PLAN, pt.show_records, "P14.T54.b.l", None)
        self.assertIn("records/P14.T54.b.md (not yet made)", out)
        self.assertIn("## P14.T54.b's records (the Risks bullets filed under it)", out)

    def test_the_listing_indents_it_and_marks_its_own_commit(self) -> None:
        log = "feat(sim): P14.T54.b.l The bump\nfeat(sim): P10.T3.d.ab Not this one\n"
        with mock.patch.object(pt, "commit_subjects", return_value=log):
            listing = run_on(NESTED_PLAN, pt.show_list, "P14", None).splitlines()
        self.assertIn("    P14.T54.b.l  The bump  [commit]", listing)
        self.assertIn("    P14.T54.b.a  The vertical structure", listing)
        self.assertIn("  P14.T54.b  The 23 → 24 batch  [records]", listing)  # no commit names the subtask itself
        self.assertIn("    P10.T3.d.a  The share, pure", listing)

    def test_a_sub_subtask_before_its_siblings_says_they_follow(self) -> None:
        out = run_on(NESTED_PLAN, pt.show_task, "P14.T54.b.a", None)
        task = out.split("## Task\n", 1)[1].split("\n## ", 1)[0]
        self.assertTrue(task.rstrip().endswith("Acceptance: `just a-check`.\n\n[…]"), task[-200:])

    def test_a_bold_four_part_id_at_the_margin_is_no_sub_subtask(self) -> None:
        # Only a heading or a nested bullet heads one; at the margin it stays its subtask's marker,
        # as a Risks record (`- **P11.T8.e.b as built**`) always read, and cuts no section short.
        lines = [
            "## Tasks",
            "",
            "### P01.T1 Task",
            "",
            "- **P01.T1.a Sub.** Body.",
            "- **P01.T1.b Other.** Body.",
            "- **P01.T1.b.a Three.** Body.",
            "",
            "Files (all of T1): `x.rs`. Acceptance: all.",
            "",
            "##### P01.T1.b.b A heading sub-subtask",
        ]
        found = pt.markers(lines)
        self.assertEqual([(m.task_id, m.level) for m in found],
                         [("P01.T1", 3), ("P01.T1.a", 7), ("P01.T1.b", 7), ("P01.T1.b", 7), ("P01.T1.b.b", 5)])
        _, _, _, shared = pt.subtasks(lines, found, found[0])
        self.assertEqual(shared, [(8, 9)])

    def test_a_deep_label_that_says_it_is_shared_shares_what_follows(self) -> None:
        lines = [
            "### P06.T5 Task",
            "",
            "- **P06.T5.a First.** Body.",
            "- **P06.T5.c Last.** Body.",
            "  - Its point.",
            "    - _Acceptance for T5, and for each subtask:_",
            "    - `just every-check`.",
        ]
        found = pt.markers(lines)
        _, _, own, shared = pt.subtasks(lines, found, found[0])
        self.assertEqual(shared, [(5, 6), (6, 7)])
        self.assertEqual(own["P06.T5.c"], [(3, 4), (4, 5)])

    def test_an_id_past_a_sub_subtask_is_refused(self) -> None:
        with self.assertRaises(SystemExit) as caught:
            run_on(NESTED_PLAN, pt.show_task, "P14.T54.b.l.a", None)
        self.assertIn("P14.T54.b.l", str(caught.exception))


# The startup and main window plans (W01.T1): W02 as they head their tasks, W03 citing W02's notes
# and a rendering plan's beside its own, and a rendering plan numbered 02 too, which a W ID never
# reads.
W02_PLAN = """\
# Plan W02: The dock

## Design notes

1. **The registry.** W02's note 1.
2. **Keyboard docking.** W02's note 2.
3. **The dock's ID.** W02's note 3.

## Tasks

### W02.T3 The panels

The panels' intro.

- **W02.T3.a The first panel.** Its body. Acceptance: `pnpm --filter hyperion test`.
- **W02.T3.b The second panel.** Its body.
  - **W02.T3.b.a The nested part** (after T3.a).
- **W02.T3.c A panel whose title wraps onto
  the next line.** Its body.

## Risks and open points

- **W02.T3.a, as built.** Its record.
"""

W03_PLAN = """\
# Plan W03: Popouts

## Design notes

1. **The popout page.** W03's note 1.
2. **The window-open allow-list.** W03's note 2.

## Tasks

### W03.T2 The keys

Free Dockview has no keyboard docking (W02's Design note 2), so the page is Design note 1's, the
dock's ID is Design note 3 of plan W02, W02.T3 (Design note 2) is this plan's, and the compile is
R04's Design note 16.
"""

R02_PLAN = """\
# R02 Another plan

## Design notes

1. **R02's registry.** R02's note 1.
2. **R02's keyboard.** R02's note 2.
3. **R02's ID.** R02's note 3.

## Tasks

### R02.T3 The rendering panels

**R02.T3.a The first.** Body.
"""

R04_PLAN = """\
# R04 Modules

## Design notes

16. **WebAssembly in module workers.** R04's note 16.
"""


def w_repo(tmp: str) -> Path:
    root = Path(tmp)
    plans = root / "docs" / "agent" / "plans"
    for rel, text in (
        ("startup-and-main-window/02-the-dock.md", W02_PLAN),
        ("startup-and-main-window/03-popouts.md", W03_PLAN),
        ("rendering-and-planets/02-another.md", R02_PLAN),
        ("rendering-and-planets/04-modules.md", R04_PLAN),
    ):
        (plans / rel).parent.mkdir(parents=True, exist_ok=True)
        (plans / rel).write_text(text, encoding="utf-8")
    return root


class StartupPlans(unittest.TestCase):
    def test_a_w_id_names_the_startup_plans(self) -> None:
        self.assertEqual(pt.PREFIX_SETS["W"], "startup-and-main-window")
        self.assertEqual(pt.ID_RE.fullmatch("W01.T4.a").groups(), ("W", "01", "4", "a", None))
        self.assertEqual(pt.normalise_id("w02.t3.A"), "W02.T3.a")
        self.assertEqual(pt.plan_prefix(Path("startup-and-main-window") / "02-the-dock.md"), "W02")
        lines = W02_PLAN.splitlines()
        self.assertEqual([(m.task_id, m.title) for m in pt.markers(lines)],
                         [("W02.T3", "The panels"), ("W02.T3.a", "The first panel"),
                          ("W02.T3.b", "The second panel"), ("W02.T3.b.a", "The nested part"),
                          ("W02.T3.c", "A panel whose title wraps onto the next line"), ("W02.T3.a", ", as built")])
        with tempfile.TemporaryDirectory() as tmp:
            root = w_repo(tmp)
            plan, _, _, target = pt.load(root, "W02.T3.a", None)  # not R02's plan, which is numbered 02 too
            self.assertEqual((plan.parent.name, target.title), ("startup-and-main-window", "The first panel"))
            out = io.StringIO()
            with mock.patch.object(pt, "commit_subjects", return_value="feat(client): W02.T3.b The second\n"), \
                    contextlib.redirect_stdout(out):
                pt.show_list(root, "w02", None)
            self.assertEqual(out.getvalue().splitlines(), [
                "## docs/agent/plans/startup-and-main-window/02-the-dock.md",
                "W02.T3  The panels",
                "  W02.T3.a  The first panel  [records]",  # its Risks bullet, filed by the W02 prefix
                "  W02.T3.b  The second panel  [commit]",
                "    W02.T3.b.a  The nested part",
                "  W02.T3.c  A panel whose title wraps onto the next line",
                "",
            ])
            accept = io.StringIO()
            with contextlib.redirect_stdout(accept):
                pt.show_acceptance(root, "W02.T3.a", None)
            self.assertIn("`pnpm --filter hyperion test`", accept.getvalue())

    def test_a_note_cited_beside_a_w_plan_is_looked_up_there(self) -> None:
        self.assertEqual(pt.plan_code(pt.PLAN_NAME_RE.search("as plan W02 has it")), "W02")
        self.assertEqual(pt.cited_notes("W02's Design note 3", "W03"), [("W02", "3")])
        self.assertEqual(pt.cited_notes("W02 (its Design note 3)", "W03"), [("W02", "3")])
        self.assertEqual(pt.cited_notes("Design note 6 of W02", "W03"), [("W02", "6")])
        self.assertEqual(pt.cited_notes("W02.T5 (Design note 2)", "W06"), [("W06", "2")])  # a task, not a plan
        with tempfile.TemporaryDirectory() as tmp:
            out = run_in(w_repo(tmp), pt.show_task, "W03.T2", None)
        notes = out.split("## Design notes cited by the task", 1)[1]
        self.assertIn("1. **The popout page.** W03's note 1.", notes)
        self.assertIn("2. **The window-open allow-list.** W03's note 2.", notes)
        self.assertNotIn("W03's note 3", notes)
        self.assertIn("[W02's design note 2, startup-and-main-window/02-the-dock.md]\n2. **Keyboard docking.**", notes)
        self.assertIn("[W02's design note 3, startup-and-main-window/02-the-dock.md]\n3. **The dock's ID.**", notes)
        self.assertNotIn("W02's note 1", notes)
        self.assertNotIn("R02's", notes)  # W02 is never the rendering plan numbered 02
        self.assertIn("[R04's design note 16, rendering-and-planets/04-modules.md]", notes)


def run_in(root: Path, fn, *args) -> str:
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        fn(root, *args)
    return out.getvalue()


# The game simulation plans (G01.T1): a G02, a G03 citing G02's notes, and a rendering R02 numbered
# alike, whose notes must never stand in for G02's.
G02_PLAN = """\
# Plan G02: The store

## Design notes

1. **The column.** G02's first note.

2. **The tick.** G02's second note.

## Tasks

### G02.T1 The tick

Size S. Design note 2.

### G02.T4 The world

- **G02.T4.c Attached groups.** After note 1.

## Risks and open points

- **T1, as built.** Its record.
"""

G03_PLAN = """\
# Plan G03: The game

## Design notes

1. **The game.** G03's first note.

2. **The schedule.** G03's second note.

## Tasks

### G03.T9 The tick contract

#### G03.T9.a The game

Its own Design note 1, G02's Design note 2 and G02 (its note 1), and R02's Design note 2;
G02.T1 (Design note 2) is a task, so that note is this plan's.
"""

G_R02_PLAN = """\
# Plan R02: Shaders

## Design notes

1. **The shader.** R02's first note.

2. **The pass.** R02's second note.

## Tasks

### R02.T1 A shader

Design note 1.
"""


def run_on_sets(fn, *args) -> str:
    """fn's output on a repository holding G02 and G03 and the rendering plan R02."""
    with tempfile.TemporaryDirectory() as tmp:
        plans = Path(tmp) / "docs" / "agent" / "plans"
        for plan_set, name, text in (
            ("game-simulation", "02-the-store.md", G02_PLAN),
            ("game-simulation", "03-the-game.md", G03_PLAN),
            ("rendering-and-planets", "02-shaders.md", G_R02_PLAN),
        ):
            (plans / plan_set).mkdir(parents=True, exist_ok=True)
            (plans / plan_set / name).write_text(text, encoding="utf-8")
        out = io.StringIO()
        with mock.patch.object(pt, "commit_subjects", return_value=""), contextlib.redirect_stdout(out):
            fn(Path(tmp), *args)
    return out.getvalue()


class GameSimulationPlans(unittest.TestCase):
    def test_a_g_id_names_the_game_simulation_plans(self) -> None:
        self.assertEqual(pt.normalise_id("g02.t4.C"), "G02.T4.c")
        self.assertEqual(pt.plan_prefix(Path("game-simulation") / "02-the-store.md"), "G02")
        self.assertEqual(pt.PREFIX_SETS["G"], "game-simulation")
        listing = run_on_sets(pt.show_list, "g02", None).splitlines()
        self.assertEqual(listing[0], "## docs/agent/plans/game-simulation/02-the-store.md")
        self.assertIn("G02.T1  The tick  [records]", listing)  # the Risks bullet filed under it
        self.assertIn("  G02.T4.c  Attached groups", listing)
        self.assertFalse(any("R02" in line for line in listing), listing)
        task = run_on_sets(pt.show_task, "G02.T4.c", None)
        self.assertIn("Plan: docs/agent/plans/game-simulation/02-the-store.md", task)
        self.assertIn("G02's first note.", task)
        self.assertNotIn("R02's", task)
        rendering = run_on_sets(pt.show_list, "R02", None).splitlines()
        self.assertEqual(rendering[:2], ["## docs/agent/plans/rendering-and-planets/02-shaders.md", "R02.T1  A shader"])
        self.assertEqual(run_on_sets(pt.show_list, "2", None).count("## docs/agent/plans/"), 2)  # no prefix: both sets

    def test_a_note_cited_beside_a_g_plan_is_looked_up_there(self) -> None:
        text = "G02's Design note 2; Design note 3 of plan G02; G02 (its note 4); G02.T1 (note 5)"
        self.assertEqual(pt.cited_notes(text, "G03"), [("G03", "5"), ("G02", "2"), ("G02", "3"), ("G02", "4")])
        out = run_on_sets(pt.show_task, "G03.T9.a", None)
        notes = out.split("## Design notes cited by the task", 1)[1].split("\n## ", 1)[0]
        self.assertIn("1. **The game.** G03's first note.", notes)
        self.assertIn("2. **The schedule.** G03's second note.", notes)  # beside G02.T1, a task
        self.assertIn("[G02's design note 1, game-simulation/02-the-store.md]\n1. **The column.**", notes)
        self.assertIn("[G02's design note 2, game-simulation/02-the-store.md]\n2. **The tick.**", notes)
        self.assertIn("[R02's design note 2, rendering-and-planets/02-shaders.md]\n2. **The pass.**", notes)
        self.assertNotIn("R02's first note.", notes)

    def test_the_grid_g_and_r07s_labels_name_no_plan(self) -> None:
        # G01's lattice and G03's points ("a point of G", "G = 1 s") and R07's check labels (G10,
        # G11) beside a citation: each note is the citing plan's own.
        text = (
            "At a point of G (Design note 3); the lattice with G = 1 s, Design note 4; G10's tolerance\n"
            "(note 5); G11 for a 13 px disc (Design note 6); in G, notes 7 and 8."
        )
        self.assertEqual(pt.cited_notes(text, "R07"), [("R07", k) for k in ("3", "4", "5", "6", "7", "8")])
        self.assertIsNone(pt.PLAN_NAME_RE.search("a point of G, G = 1 s"))
        # No plan of another set cites a G plan's note.
        cited = [
            f"{plan.relative_to(REPO)}: {owner} note {key}"
            for plan in sorted(PLANS.glob("*/[0-9][0-9]-*.md"))
            if (prefix := pt.plan_prefix(plan)) and prefix[0] != "G"
            for owner, key in pt.cited_notes(plan.read_text(encoding="utf-8"), prefix)
            if owner[0] == "G"
        ]
        self.assertEqual(cited, [])


REPO = Path(__file__).resolve().parents[4]
PLANS = REPO / "docs" / "agent" / "plans"


@unittest.skipUnless(PLANS.is_dir(), "no docs/agent/plans in this checkout")
class RepositoryPlans(unittest.TestCase):
    def test_every_bold_task_title_at_the_margin_is_a_marker(self) -> None:
        missed = []
        for plan in sorted(PLANS.glob("*/[0-9][0-9]-*.md")):
            lines = plan.read_text(encoding="utf-8").splitlines()
            found = {m.line for m in pt.markers(lines)}
            missed += [
                f"{plan.relative_to(REPO)}:{i + 1}: {line[:90]}"
                for i, line in enumerate(lines)
                if pt.WRAPPED_OPEN_RE.match(line) and i not in found
            ]
        self.assertEqual(missed, [])

    def test_the_skys_wrapped_census_tasks_are_found(self) -> None:
        plan = next(PLANS.glob("rendering-and-planets/06-*.md"), None)
        if plan is None:
            self.skipTest("no plan R06")
        ids = {m.task_id for m in pt.markers(plan.read_text(encoding="utf-8").splitlines())}
        for task_id in ("R06.T8.g", "R06.T8.h", "R06.T8.i", "R06.T8.l", "R06.T8.m", "R06.T8.n"):
            self.assertIn(task_id, ids)

    def test_every_acceptance_lead_in_prints_its_first_bullet(self) -> None:
        """A lead-in in a Tasks section followed by a bullet (nested under it, for a bullet lead-in)
        is printed with that bullet for the task it belongs to (R06.T8.g, R08.T1, P11.T16, …)."""
        missed, checked = [], 0
        for plan in sorted(PLANS.glob("*/[0-9][0-9]-*.md")):
            lines = plan.read_text(encoding="utf-8").splitlines()
            found = pt.markers(lines)
            task_lines = {m.line for m in found}
            tasks = pt.named_section(lines, "tasks")
            for i in range(*tasks) if tasks else ():
                if not pt.LEAD_IN_RE.search(lines[i]):
                    continue
                nxt = next((j for j in range(i + 1, tasks[1]) if lines[j].strip()), None)
                floor = pt.indent(lines[i]) + (1 if pt.BULLET_RE.match(lines[i]) else 0)
                if nxt is None or nxt in task_lines or not pt.BULLET_RE.match(lines[nxt]) or pt.indent(lines[nxt]) < floor:
                    continue
                owner = [m for m in found if m.line < i]
                paras = [p for _, ps in pt.acceptance_groups(lines, found, owner[-1]) for p in ps] if owner else []
                checked += 1
                if not any(f"{lines[i]}\n" in p and lines[nxt] in p for p in paras):
                    missed.append(f"{plan.relative_to(REPO)}:{i + 1}: {lines[i].strip()[:80]}")
        self.assertEqual(missed, [])
        self.assertGreater(checked, 0)


if __name__ == "__main__":
    unittest.main()

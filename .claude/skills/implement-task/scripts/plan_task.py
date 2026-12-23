#!/usr/bin/env python3
"""Extract tasks from HYPERION action plans (docs/agent/plans/<feature>/NN-*.md).

Usage:
    plan_task.py P02.T5.a              Task text with the plan header, the ordering notes, the
                                       phase intro and every design note the task cites.
    plan_task.py P02.T5.a --context    The same, plus the plan's Generator version and Risks
                                       sections and, for a split plan, the task's record files
                                       (earlier tasks' as-built records live there).
    plan_task.py P02.T5 --acceptance   Only the acceptance criteria (all subtasks, each labelled),
                                       with the list a lead-in such as `Acceptance:` introduces,
                                       the commands quoted in them, and the lines of Risks and of
                                       the plan's record files naming the task.
    plan_task.py P14.T53.b --records   The task's records as built: its record file's path (where
                                       a new record goes) and its records, in either layout, with
                                       its parent's, then the records of other tasks naming it.
    plan_task.py --list [P02]          Every task ID and title under Tasks, a subtask indented by
                                       two spaces and a sub-subtask by four, marked [commit] where a
                                       commit subject starts with the ID and [records] where the
                                       task has records of its own.
    --feature <dir>                    Pick the plan set when an ID exists in several.

IDs are case-insensitive: p02.t5.a is read as P02.T5.a. The prefix picks the plan set: `P` for
galaxy-generation, `R` for rendering-and-planets, `G` for game-simulation, `W` for
startup-and-main-window (`--feature` overrides it). Every mode takes a sub-subtask (P14.T54.b.l, P09.T28.b.b, P10.T3.d.a): its text is its own
bullet inside its subtask's own paragraphs (without its siblings'), under its task's intro and
shared paragraphs, and its records are its subtask's.

Records as built come in two layouts, read alike. Inline: top-level bullets of the plan's "Risks
and open points". Split (plan_split.py beside this script makes it): one file per task,
`<plan-dir>/<plan-stem>/records/<KEY>.md`, KEY the ID cut to one subtask letter, linked from the
task's entry by a `Records:` line, while Risks keeps the open points and the records of no one
task. In the inline layout `--records` shows the bullets the split would file under the task,
by assign_records()'s rule.

Task markers the parser understands: `### P01.T1 Title` / `#### P01.T1.a Title` headings,
`**P05.T1.a Title.** body` paragraphs and `- **P08.T2.a Title.** body` bullets, whose bold title
may wrap onto the next lines of its paragraph (R06.T8.g's does), and a sub-subtask's bullet nested
in its subtask's entry under Tasks, `    - **P14.T54.b.l The bump** (B4, …).`, an ID and a title
(a nested record such as `  - **P14.T54.b.i's …**` is no marker). A subtask also gets its parent's
intro, the intro of the enclosing `### Phase …` heading, and the paragraphs its parent shares among
all subtasks: a labelled paragraph (Files, Accept, Acceptance, Tests) that says so ("Acceptance for
T6", "Files (all of T2)"), and the labelled paragraphs after the last subtask whose label no earlier
subtask uses for a paragraph of its own, or that stand back at the margin after a bulleted subtask.
An acceptance paragraph or bullet whose last line ends with its marker (`… Acceptance:`,
`- **Acceptance:**`, `- **Acceptance.**`, `- _Accept:_`, `- **Acceptance as built:**`) keeps the
bulleted list that follows it (R06.T8.g's, R08.T1's).
Tests: test_plan_task.py beside this script.

Design notes: `28. **Title.**` numbered items and `**D4. Title.**` or `**D8a. Title.**`
paragraphs, cited as "Design note 7", "design notes 7 and 13", "notes 8–10", "D4" or "D8a". A
citation with a plan named next to it ("plan 04's design note 15", "(plan 04, note 12)", "D8 of
plan 02") or an "its D6" after a plan named in the same paragraph is looked up in that plan.
Another plan is named as "plan 04" or "galaxy plan 04" (always a galaxy plan, including from the
rendering plans, where R04 shares the number), as "R10", "R10's" or "plan R10" (a rendering plan)
as "G02", "G02's" or "plan G02" (a game simulation plan), or as "W02", "W02's" or "plan W02" (a
startup and main window plan): "R10's Design note 7", "R11 (Design note 7)" and "R10 (its Design note
7)" resolve to R10's note, "G02's Design note 21" to G02's, "W02's Design note 3" to W02's.
"""

from __future__ import annotations

import argparse
import re
import shlex
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path

sys.dont_write_bytecode = True

# The task-ID prefix names the plan set: P for the galaxy plans, R for the rendering plans, G for
# the game simulation plans, W for the startup and main window plans.
PREFIX_SETS = {
    "P": "galaxy-generation",
    "R": "rendering-and-planets",
    "G": "game-simulation",
    "W": "startup-and-main-window",
}
# A task (P02.T5), a subtask (P05.T1.a) or a sub-subtask (P14.T54.b.l). A sub-subtask is headed
# by a heading or by a bullet nested in its subtask's entry, never at the margin, where a Risks
# record such as `- **P11.T8.e.b as built**` reads as its subtask's marker, as it always has.
ID_RE = re.compile(r"([PRGW])(\d{2})\.T(\d+)(?:\.([a-z]+)(?:\.([a-z]+))?)?")
HEADING_TASK_RE = re.compile(r"^(#{2,6})\s+([PRGW]\d{2}\.T\d+(?:\.[a-z]+){0,2})\b\s*(.*)$")
INLINE_TASK_RE = re.compile(r"^(?:[-*]\s+)?\*\*([PRGW]\d{2}\.T\d+(?:\.[a-z]+)?)\b\s*([^*]*?)\.?\*\*")
# A bold title that wraps (R06.T8.g's `- **R06.T8.g Census cost: … P11.T16 and` / `  P11.T17.c).**`),
# matched against the marker's line joined to the next lines of its paragraph. Only an ID followed by
# a title counts, so a wrapped Risks record such as `- **P14.T1.a's … as built …**` stays out.
WRAPPED_OPEN_RE = re.compile(r"^(?:[-*]\s+)?\*\*[PRGW]\d{2}\.T\d+(?:\.[a-z]+)?(?:\s|$)")
WRAPPED_TASK_RE = re.compile(r"^(?:[-*]\s+)?\*\*([PRGW]\d{2}\.T\d+(?:\.[a-z]+)?)\s+([^*]*?)\.?\*\*")
# A sub-subtask's bullet nested in its subtask's entry (`    - **P14.T54.b.l The bump** (B4, …).`,
# `  - **P10.T3.d.a The share, pure.** …`): its ID, then a title, so that a nested record such as
# `  - **P14.T54.b.i's …**` stays out. markers() takes it only inside its own subtask's section.
NESTED_OPEN_RE = re.compile(r"^\s+[-*]\s+\*\*[PRGW]\d{2}\.T\d+(?:\.[a-z]+){2}(?:\s|$)")
NESTED_TASK_RE = re.compile(r"^\s+[-*]\s+\*\*([PRGW]\d{2}\.T\d+(?:\.[a-z]+){2})\s+([^*]*?)\.?\*\*")
NESTED = 8  # a nested sub-subtask marker's level, below an inline marker's 7
WRAP_LINES = 3  # lines a wrapped title may continue onto (R06.T7.c's takes two)
HEADING_RE = re.compile(r"^(#{1,6})\s")
BULLET_RE = re.compile(r"^\s*[-*]\s")
NOTE_START_RES = (
    re.compile(r"^(\d+)\.\s+\*\*"),  # 28. **Title.**
    re.compile(r"^\*\*D(\d+[a-z]?)\.\s"),  # **D4. Title.**, **D8a. Title.**
    re.compile(r"^[-*]\s+\*\*D(\d+[a-z]?)\.\s"),  # - **D4. Title.**
    re.compile(r"^#{3,5}\s+D(\d+[a-z]?)\b"),  # ### D4 Title
)
NOTE_KEY = r"\d{1,2}[a-z]?(?!\w)"
NOTE_REF_RES = (
    # "D4", "D8a", "D8–D10"
    re.compile(r"\bD" + NOTE_KEY + r"(?:\s*[–-]\s*D" + NOTE_KEY + r")?"),
    # "Design note 7", "design notes 7 and 13", "notes 8–10", and a bare "note 5" after a first citation.
    re.compile(r"\b(?:[Dd]esign\s+)?[Nn]otes?\s+(D?" + NOTE_KEY + r"(?:\s*(?:,|and|or|–|-)\s*D?" + NOTE_KEY + r")*)"),
)
NOTE_ITEM_RE = re.compile(r"D?(\d{1,2}[a-z]?)(?:\s*[–-]\s*D?(\d{1,2}[a-z]?))?")
# Another plan named right before or after a citation, or "its" referring back to one. A plan is
# named as "plan 04" or "galaxy plan 04" (group 1: a galaxy plan, P04, in either plan set, since
# the rendering plans call galaxy plans "plan 14" and their own "R14"), as "R10" or "plan R10"
# (group 2: a rendering plan), as "G02" or "plan G02" (group 3: a game simulation plan) or as "W02"
# or "plan W02" (group 4: a startup and main window plan). "R10.T3", "G02.T4" and "W02.T3" are tasks,
# not plans named before a note. A lone "G" (the gravitational constant, a grid's point) names no
# plan.
PLAN_REF = (
    r"(?:\b(?:[Gg]alaxy\s+)?[Pp]lans?\s+(\d{1,2})\b|\b(?:[Pp]lan\s+)?R(\d{2})\b(?!\.T)"
    r"|\b(?:[Pp]lan\s+)?G(\d{2})\b(?!\.T)|\b(?:[Pp]lan\s+)?W(\d{2})\b(?!\.T))"
)
PLAN_BEFORE_RE = re.compile(PLAN_REF + r"(?:['’]s)?\s*,?\s*(?:\(\s*)?(?:[Ii]ts\s+)?$")
PLAN_AFTER_RE = re.compile(r"\s+(?:of|in|from)\s+" + PLAN_REF)
ITS_BEFORE_RE = re.compile(r"\b[Ii]ts\s+$")
PLAN_NAME_RE = re.compile(PLAN_REF)
PARAGRAPH_BREAK_RE = re.compile(r"\n\s*\n|\n\s*[-*]\s")
COMMAND_RE = re.compile(r"`((?:just|cargo|pnpm|grep|rg|git|python3?|uvx|wasmtime)\b[^`]*)`")
ACCEPT_RE = re.compile(r"(?<![A-Za-z])Accept(?:ance)?\b")
# The end of a lead-in that introduces a list of criteria: "Acceptance:", "**Acceptance:**",
# "**Acceptance.**", "_Accept:_", "**Acceptance as built:**", "Acceptance for T5.b and T5.c:". A
# plain sentence ending "Acceptance." introduces nothing, so a full stop counts only inside emphasis.
LEAD_IN_RE = re.compile(
    r"(?<![A-Za-z])Accept(?:ance)?(?: (?:as|for) [^:*_`\n]{1,40}?)?(?::(?:\*\*|_)?|\.(?:\*\*|_))\s*$"
)
# A paragraph or bullet that starts with one of these labels: "Files:", "- **Accept:**", "_Tests:_".
LABEL_RE = re.compile(r"^\s*(?:[-*]\s+)?(?:\*\*|_)?(Files|Accept(?:ance)?|Tests?)\b")
SHARED_RE = re.compile(r"\((?:all of|for all of) T\d+\)|\bfor T\d+\b(?!\.)|\beach subtask\b|\ball subtasks\b", re.I)
CLAUSE_SPLIT_RE = re.compile(r"(?<=;)\s+|(?<=\.)\s+(?=[A-Z`])|(?<=\.\*\*)\s+")
CARGO_VALUE_FLAGS = {
    "-p", "--package", "--test", "--bench", "--example", "--bin", "--exclude", "-F", "--features",
    "--target", "--target-dir", "--profile", "--manifest-path", "-j", "--jobs", "--color",
    "--message-format", "--config", "-Z",
}
GREP_VALUE_FLAGS = {"-m", "--max-count", "-A", "-B", "-C", "-d", "-D", "-g", "--glob", "-t", "--type", "-T"}


@dataclass
class Marker:
    line: int  # 0-based index into the plan's lines
    task_id: str
    title: str
    level: int  # heading level, 7 for an inline paragraph/bullet marker, NESTED for a nested one


# The records layout. A plan's as-built records are either inline, as top-level bullets of its
# "Risks and open points" (every plan until it is split), or split: each task's records in its own
# file, `<plan-dir>/<plan-stem>/records/<KEY>.md`, which the task's entry under Tasks links with
# RECORD_LINE, while the Risks section keeps the open points and the records of no one task, after
# RECORDS_INDEX. plan_split.py (beside this script) makes and checks the split.
RECORDS_DIR = "records"
RECORD_LINE = "Records: [{rel}]({rel})."
RECORDS_INDEX = (
    "Task records as built: [{stem}/{dir}/]({stem}/{dir}/), one file per task, each linked from its"
    " entry under Tasks."
)
# The split's marks: a line of its own inside a Risks bullet, at the indent of the bullet's text and
# outside a code fence, that overrides the rule for it. The keep mark keeps the bullet in Risks
# whatever it names; the file mark, `<!-- plan-split: file under P06.T28.f -->`, files it under the
# task it names. plan_split.py writes them for `--keep` and `--assign`, so a bullet lies where they
# put it on every later split, and a record file's file mark tells `--verify` how its bullet got
# there. HTML comments, Prettier leaves them as they are.
KEEP_MARK = "<!-- plan-split: keep -->"
FILE_MARK = "<!-- plan-split: file under {task} -->"
FILE_MARK_RE = re.compile(r"<!-- plan-split: file under ([PRGW]\d{2}\.T\d+(?:\.[a-z]+){0,2}) -->")
RECORD_HEADER = (
    "# {key}: records as built\n"
    "\n"
    "The as-built records of {key}, moved from the Risks and open points of\n"
    "[{plan}](../../{plan}). A new record goes at the end, in the same form.\n"
    "\n"
)


def records_dir(plan: Path) -> Path:
    """Where a split plan keeps its task records: `<plan-dir>/<plan-stem>/records/`."""
    return plan.parent / plan.stem / RECORDS_DIR


def record_key(task_id: str) -> str:
    """The record file a task's records go in: its ID cut to one subtask letter. A sub-subtask is
    recorded with its subtask (P14.T54.b.i in P14.T54.b's file), and a subtask's parts and steps
    in the subtask's own."""
    return ".".join(task_id.split(".")[:3])


def record_file_key(task_id: str, task_ids: set[str]) -> str | None:
    """The record file of a task in a plan whose Tasks section has `task_ids`: record_key()'s if
    that task has an entry there, else its parent's (P11.T4.h, added as built with no entry of its
    own, is P11.T4's); None when neither has one."""
    key = record_key(task_id)
    if key in task_ids:
        return key
    parent = ".".join(key.split(".")[:2])
    return parent if parent in task_ids else None


def record_path(plan: Path, task_id: str, task_ids: set[str] | None = None) -> Path:
    key = record_file_key(task_id, task_ids) if task_ids is not None else None
    return records_dir(plan) / f"{key or record_key(task_id)}.md"


def record_rel(plan: Path, key: str) -> str:
    """A record file's path relative to the plan's directory, `/`-separated on every platform."""
    return f"{plan.stem}/{RECORDS_DIR}/{key}.md"


def is_split(plan: Path) -> bool:
    return records_dir(plan).is_dir()


@dataclass
class RiskItem:
    """A top-level block of the Risks section: a bullet with everything nested under it, a margin
    paragraph or a heading. Lines [start, body_end) are its text, [body_end, end) the blank lines
    after it."""

    start: int
    body_end: int
    end: int
    kind: str  # "bullet", "para" or "heading"
    under_heading: bool  # after a sub-heading of the Risks section
    names: list[str]  # the tasks of this plan it names (assign_records() says where it looks)
    key: str | None  # the record file it belongs to, or None to stay in Risks
    why: str  # how it was assigned, or why it stays


ITEM_START_RE = re.compile(r"^(?:[-*+]\s|\d+[.)]\s|#)")
CODE_SPAN_RE = re.compile(r"`[^`]*`")
TITLE_RES = (re.compile(r"^\*\*(.+?)\*\*"), re.compile(r"^_(.+?)_(?=[\s.,:;)]|$)"))
TAIL_END_RE = re.compile(r"[.:](?=\s|$)")
REVALIDATED_RE = re.compile(r"\s*Re-validated\b", re.I)


def risk_items(lines: list[str], span: tuple[int, int]) -> list[RiskItem]:
    """The Risks section's top-level items (`span` is named_section's, heading line included)."""
    return top_items(lines, span[0] + 1, span[1])


def top_items(lines: list[str], start: int, stop: int) -> list[RiskItem]:
    """The top-level items of lines[start:stop]. A new item starts at a margin bullet, a margin
    numbered item, a heading, or a margin line after a blank line (or the first margin line); any
    other margin line continues the item before it (Markdown's lazy continuation). Lines before the
    first item belong to none."""
    starts: list[int] = []
    for i in range(start, stop):
        line = lines[i]
        if not line.strip() or line[:1].isspace():
            continue
        if ITEM_START_RE.match(line) or not starts or not lines[i - 1].strip():
            starts.append(i)
    items, under = [], False
    for k, i in enumerate(starts):
        stop_k = starts[k + 1] if k + 1 < len(starts) else stop
        body_end = stop_k
        while body_end > i + 1 and not lines[body_end - 1].strip():
            body_end -= 1
        line = lines[i]
        kind = "heading" if line.startswith("#") else "bullet" if ITEM_START_RE.match(line) else "para"
        under = under or kind == "heading"
        items.append(RiskItem(i, body_end, stop_k, kind, under, [], None, ""))
    return items


def item_head(lines: list[str], item: RiskItem) -> tuple[str, str]:
    """An item's title and the rest of its first sentence: the bold (or italic) span it opens with
    and the text after it up to a full stop or colon (200 characters at most); for an item with no
    such span, its first sentence (300 at most) and nothing."""
    para = []
    for i in range(item.start, item.body_end):
        if i > item.start and (not lines[i].strip() or BULLET_RE.match(lines[i]) or HEADING_RE.match(lines[i])):
            break
        para.append(lines[i].strip())
    text = re.sub(r"^(?:[-*+]|\d+[.)])\s+", "", " ".join(para))
    for pattern in TITLE_RES:
        if m := pattern.match(text):
            tail = text[m.end() :]
            stop = TAIL_END_RE.search(tail)
            return m.group(1), tail[: stop.end() if stop else 200][:200]
    stop = TAIL_END_RE.search(text)
    return text[: stop.end() if stop else 300][:300], ""


def decision_tasks(text: str, prefix: str) -> list[str]:
    """The tasks of this plan that decision files named in `text` are about: for plan P14,
    `decision-p14-t51a-partition` is P14.T51.a's, `decision-p14-t51-batch` P14.T51's, and
    `decision-r08-t4ef-storage` (in R08) is R08.T4.e's and R08.T4.f's."""
    found: list[str] = []
    for m in re.finditer(r"\bdecision-" + re.escape(prefix.lower()) + r"-t(\d+)([a-z]*)(?=[-.\s,;)`]|$)", text):
        base = f"{prefix}.T{int(m.group(1))}"
        for name in [f"{base}.{c}" for c in m.group(2)] or [base]:
            if name not in found:
                found.append(name)
    return found


def named_tasks(text: str, prefix: str) -> list[str]:
    """This plan's task IDs that `text` names, in order: `P14.T53.b` or `T53.b` for plan P14, ranges
    expanded (`T11.a–c` is T11.a, T11.b and T11.c; `T41–T43` is T41, T42 and T43). Another plan's
    IDs (`P06.T33` in plan 14) are not this plan's."""
    own = r"(?:" + re.escape(prefix) + r"\.)?"
    token = re.compile(r"(?<![\w.])" + own + r"T(\d+)((?:\.[a-z]+)*)(?!\w)")
    # The rest of a range: `–T43`, `–P14.T43`, `–T5.c` or a subtask letter, `–c`.
    range_re = re.compile(r"\s*[–-]\s*(?:" + own + r"T(\d+)((?:\.[a-z]+)*)(?!\w)|([a-z])(?!\w))")
    found: list[str] = []

    def add(number: str, letters: str) -> None:
        name = f"{prefix}.T{int(number)}{letters}"
        if name not in found:
            found.append(name)

    for m in token.finditer(text):
        add(m.group(1), m.group(2))
        r = range_re.match(text, m.end())
        if r is None:
            continue
        first, letters = int(m.group(1)), m.group(2)
        if r.group(3) and re.fullmatch(r"\.[a-z]", letters):  # T11.a–c
            for c in range(ord(letters[1]) + 1, ord(r.group(3)) + 1):
                add(str(first), f".{chr(c)}")
        elif r.group(1):
            last, last_letters = int(r.group(1)), r.group(2)
            if not letters and not last_letters and 0 < last - first <= 30:  # T41–T43
                for n in range(first + 1, last + 1):
                    add(str(n), "")
            elif last == first and re.fullmatch(r"\.[a-z]", letters) and re.fullmatch(r"\.[a-z]", last_letters):
                for c in range(ord(letters[1]) + 1, ord(last_letters[1]) + 1):  # T5.b–T5.c
                    add(str(first), f".{chr(c)}")
            else:
                add(r.group(1), last_letters)
    return found


def assign_records(lines: list[str], items: list[RiskItem], prefix: str, task_ids: set[str]) -> None:
    """Give each Risks item the record file it belongs to (`key`), or None to stay in Risks, and
    say why (`why`). The rule:

    - Only a top-level bullet before any sub-heading of the section moves, and not a re-validation
      (a title opening "Re-validated"): implement-task and revalidate-plan look for those in Risks.
      Nor does a bullet with a keep mark (split_mark()), and one with a file mark is filed under
      its task, record_file_key()'s file, whatever it names and wherever it stands in Risks.
    - It belongs to the tasks of this plan that its title names (the bold or italic span it opens
      with, code spans aside). If the title names none: those that the rest of its first sentence
      names ("**Deferred findings (2026-10-13 rule)**, from P14.T49.e:"), else those whose
      decision files its title or first sentence names ("**Ruled by "main"**
      (decision-p14-t51a-partition, 2026-10-16)" is P14.T51.a's).
    - Each named task is filed under record_file_key(): a sub-subtask with its subtask, a task with
      no entry under Tasks with its parent; one with neither is not a file.
    - One file: it moves there. Several files of one task's subtasks (T28.a–c): the task's own
      file. A title that names several tasks ("Deviations in T4 and T5, as built"): the first
      named, whose as-built it is, the others built beside it; plan_task.py's searches find it
      from the others by name. A first sentence or decision files naming several tasks: it stays,
      a record of no one task (a phase's validation, a ruling across tasks).
    """
    for item in items:
        mark = split_mark(lines, item) if item.kind == "bullet" else None
        if mark == KEEP_MARK:
            item.why = "a keep mark"
            continue
        if mark is not None:  # a file mark, under a sub-heading too
            task = FILE_MARK_RE.fullmatch(mark).group(1)
            item.names = [task]
            item.key = record_file_key(task, task_ids)
            item.why = "a file mark" if item.key else f"its file mark names no task under Tasks: {task}"
            continue
        if item.kind != "bullet" or item.under_heading:
            item.why = "a sub-heading's item" if item.under_heading else f"a {item.kind}, not a bullet"
            continue
        title, tail = item_head(lines, item)
        if REVALIDATED_RE.match(title):
            item.why = "a re-validation of the plan"
            continue
        names, where = named_tasks(CODE_SPAN_RE.sub(" ", title), prefix), "title"
        if not names:
            names, where = named_tasks(CODE_SPAN_RE.sub(" ", tail), prefix), "first sentence"
        if not names:
            names, where = decision_tasks(title + " " + tail, prefix), "decision file"
        item.names = names
        if not names:
            item.why = "names no task"
            continue
        keys = list(dict.fromkeys(k for k in (record_file_key(n, task_ids) for n in names) if k))
        if not keys:
            item.why = f"its {where} names no task under Tasks: " + ", ".join(names)
            continue
        tops = list(dict.fromkeys(".".join(k.split(".")[:2]) for k in keys))
        if len(keys) == 1:
            item.key, item.why = keys[0], f"its {where} names it"
        elif len(tops) == 1 and tops[0] in task_ids:
            item.key, item.why = tops[0], f"its {where} names subtasks of it"
        elif where == "title":
            item.key, item.why = keys[0], "its title names it first, of " + ", ".join(keys)
        else:
            item.why = f"its {where} names several tasks: " + ", ".join(keys)


def unfenced(lines: list[str], item: RiskItem) -> tuple[list[str], bool]:
    """A Risks item's lines after its first that lie outside its code fences (a fence's own lines
    count as inside), and whether a fence is still open at its end."""
    fenced, out = False, []
    for line in lines[item.start + 1 : item.body_end]:
        if line.lstrip().startswith(("```", "~~~")):
            fenced = not fenced
        elif not fenced:
            out.append(line)
    return out, fenced


def split_mark(lines: list[str], item: RiskItem) -> str | None:
    """The split's mark a Risks bullet holds (KEEP_MARK, or a FILE_MARK naming its task): a line
    of its own at the indent of the bullet's text, outside a code fence (a mark quoted in a fence,
    or nested deeper, marks nothing); the last if several; None for none."""
    depth = len(re.match(r"(?:[-*+]|\d+[.)])\s+|", lines[item.start]).group(0))
    found = None
    for line in unfenced(lines, item)[0]:
        if depth and indent(line) == depth and (line.strip() == KEEP_MARK or FILE_MARK_RE.fullmatch(line.strip())):
            found = line.strip()
    return found


def plan_prefix(plan: Path) -> str | None:
    """The plan's task-ID prefix, `P14`, `R08`, `G02` or `W02`, from its set and number; None for a plan
    set with no prefix of its own."""
    letter = next((k for k, v in PREFIX_SETS.items() if v == plan.parent.name), None)
    return letter + plan.name[:2] if letter else None


def task_markers(lines: list[str], all_markers: list[Marker]) -> list[Marker]:
    """The markers of the Tasks section (a Risks record such as `- **P14.T39 and ruling 35.6, as
    built**` reads as a marker too), or every marker when the plan has no Tasks section."""
    tasks = named_section(lines, "tasks")
    return [m for m in all_markers if tasks is None or tasks[0] < m.line < tasks[1]]


def classified_risks(plan: Path, lines: list[str]) -> list[RiskItem]:
    """The plan's Risks items, each assigned as assign_records() says (none in a plan set with no
    task-ID prefix)."""
    span = named_section(lines, "risks")
    prefix = plan_prefix(plan)
    if span is None or prefix is None:
        return []
    items = risk_items(lines, span)
    ids = {m.task_id for m in task_markers(lines, markers(lines))}
    assign_records(lines, items, prefix, ids)
    return items


def repo_root() -> Path:
    try:
        out = subprocess.run(
            ["git", "rev-parse", "--show-toplevel"], capture_output=True, text=True, check=True
        )
        return Path(out.stdout.strip())
    except (OSError, subprocess.CalledProcessError):
        # .claude/skills/implement-task/scripts/plan_task.py -> repository root
        return Path(__file__).resolve().parents[4]


def normalise_id(task_id: str) -> str:
    """P, R, G or W and T upper case, the subtask letters lower case: `p02.t5.A` -> `P02.T5.a`,
    `p14.t54.B.i` -> `P14.T54.b.i`, `g02.t4.C` -> `G02.T4.c`."""
    m = re.fullmatch(r"([PpRrGgWw])(\d{2})\.[Tt](\d+)((?:\.[A-Za-z]+)*)", task_id.strip())
    if m is None:
        return task_id
    return f"{m.group(1).upper()}{m.group(2)}.T{m.group(3)}" + m.group(4).lower()


def plan_code(m: re.Match[str]) -> str:
    """The plan a PLAN_REF match names, as "P04" (a galaxy plan), "R10" (a rendering plan), "G02" (a
    game simulation plan) or "W02" (a startup and main window plan)."""
    if m.group(1):
        return f"P{m.group(1).zfill(2)}"
    if m.group(2):
        return f"R{m.group(2)}"
    return f"G{m.group(3)}" if m.group(3) else f"W{m.group(4)}"


def prefix_feature(prefix: str, feature: str | None, root: Path) -> str | None:
    """The plan set to search: the one given, else the prefix's own if it exists, else all (None)."""
    if feature is not None:
        return feature
    name = PREFIX_SETS.get(prefix.upper())
    return name if name and (root / "docs" / "agent" / "plans" / name).is_dir() else None


def plan_sets(root: Path, feature: str | None) -> list[Path]:
    base = root / "docs" / "agent" / "plans"
    if not base.is_dir():
        sys.exit(f"no plans directory at {base}")
    sets = sorted(p for p in base.iterdir() if p.is_dir())
    if feature is not None:
        sets = [p for p in sets if p.name == feature]
        if not sets:
            names = ", ".join(p.name for p in sorted(base.iterdir()) if p.is_dir())
            sys.exit(f"no plan set named {feature!r}; available: {names}")
    return sets


def find_plan(root: Path, prefix: str, plan_no: str, feature: str | None) -> Path:
    feature = prefix_feature(prefix, feature, root)
    matches = [f for s in plan_sets(root, feature) for f in sorted(s.glob(f"{plan_no}-*.md"))]
    if not matches:
        sys.exit(f"no plan numbered {plan_no} under docs/agent/plans/{feature or '*'}/")
    if len(matches) > 1:
        listing = "\n  ".join(str(m.relative_to(root)) for m in matches)
        sys.exit(f"plan {plan_no} exists in several plan sets; pass --feature:\n  {listing}")
    return matches[0]


def wrapped_marker(lines: list[str], i: int, opener=WRAPPED_OPEN_RE, title=WRAPPED_TASK_RE) -> re.Match[str] | None:
    """A bold task title that opens on line `i` and closes on one of the next `WRAP_LINES` lines of
    the same paragraph (no blank line, bullet or heading between), matched on the joined lines."""
    if not opener.match(lines[i]):
        return None
    text = lines[i].rstrip()
    if m := title.match(text):
        return m
    for line in lines[i + 1 : i + 1 + WRAP_LINES]:
        if not line.strip() or BULLET_RE.match(line) or HEADING_RE.match(line):
            return None
        text += " " + line.strip()
        if m := title.match(text):
            return m
    return None


def markers(lines: list[str]) -> list[Marker]:
    """The plan's task markers in line order: headings and bold titles at the margin anywhere (a
    Risks record that opens with an ID reads as one too; task_markers() keeps the Tasks section's),
    and a sub-subtask's nested bullet inside its subtask's section under Tasks (`NESTED_TASK_RE`)."""
    found = []
    for i, line in enumerate(lines):
        if m := HEADING_TASK_RE.match(line):
            found.append(Marker(i, m.group(2), m.group(3).strip(), len(m.group(1))))
        elif m := INLINE_TASK_RE.match(line):
            found.append(Marker(i, m.group(1), m.group(2).strip(), 7))
        elif m := wrapped_marker(lines, i):
            found.append(Marker(i, m.group(1), " ".join(m.group(2).split()), 7))
    tasks = named_section(lines, "tasks")
    nested = []
    for k, owner in enumerate(found):
        if owner.task_id.count(".") != 2 or (tasks is not None and not tasks[0] < owner.line < tasks[1]):
            continue
        stop = min(found[k + 1].line if k + 1 < len(found) else len(lines), section_end(lines, owner, found))
        for i in range(owner.line + 1, stop):
            m = wrapped_marker(lines, i, NESTED_OPEN_RE, NESTED_TASK_RE)
            if m and m.group(1).rsplit(".", 1)[0] == owner.task_id:
                nested.append(Marker(i, m.group(1), " ".join(m.group(2).split()), NESTED))
    return sorted(found + nested, key=lambda mk: mk.line)


def heading_level(line: str) -> int | None:
    m = HEADING_RE.match(line)
    return len(m.group(1)) if m else None


def section_end(lines: list[str], marker: Marker, all_markers: list[Marker]) -> int:
    """First line after the marker's section. A heading's runs to the next heading of its level or
    above; an inline marker's to the next heading or inline marker; a nested marker's also to the
    next nested one, or to the first line back at its bullet's indent that starts a block (a bullet,
    or a line after a blank one)."""
    ends = {m.line for m in all_markers if m.level in (7, marker.level)} if marker.level > 6 else set()
    for j in range(marker.line + 1, len(lines)):
        level = heading_level(lines[j])
        if marker.level <= 6:
            if level is not None and level <= marker.level:
                return j
        else:
            if level is not None:
                return j
            if j in ends:
                return j
            if (
                marker.level == NESTED
                and lines[j].strip()
                and indent(lines[j]) <= indent(lines[marker.line])
                and (BULLET_RE.match(lines[j]) or not lines[j - 1].strip())
            ):
                return j
    return len(lines)


def named_section(lines: list[str], title_prefix: str) -> tuple[int, int] | None:
    for i, line in enumerate(lines):
        if line.startswith("## ") and line[3:].strip().lower().startswith(title_prefix):
            end = next((j for j in range(i + 1, len(lines)) if lines[j].startswith("## ")), len(lines))
            return i, end
    return None


def design_notes(lines: list[str]) -> dict[str, str]:
    """This plan's design notes by key: "7", or "8a" for a lettered note."""
    span = named_section(lines, "design notes")
    if span is None:
        return {}
    start, end = span
    starts: list[tuple[int, str]] = []
    for i in range(start + 1, end):
        for pattern in NOTE_START_RES:
            if m := pattern.match(lines[i]):
                starts.append((i, m.group(1)))
                break
    notes = {}
    for k, (i, key) in enumerate(starts):
        stop = starts[k + 1][0] if k + 1 < len(starts) else end
        # A sub-heading between two notes (plan 04 groups its notes) belongs to neither.
        stop = next((j for j in range(i + 1, stop) if heading_level(lines[j]) is not None), stop)
        notes[key] = "\n".join(lines[i:stop]).rstrip()
    return notes


def note_order(key: str) -> tuple[int, str]:
    return int(key.rstrip("abcdefghijklmnopqrstuvwxyz")), key.lstrip("0123456789")


def note_keys(listed: str) -> list[str]:
    """Keys of a citation's list: "7 and 13" -> 7, 13; "8–10" -> 8, 9, 10; "D8a" -> 8a."""
    keys = []
    for m in NOTE_ITEM_RE.finditer(listed):
        first, last = m.group(1), m.group(2)
        if last and first.isdigit() and last.isdigit() and 0 < int(last) - int(first) <= 20:
            keys += [str(n) for n in range(int(first), int(last) + 1)]
        else:
            keys += [k for k in (first, last) if k]
    return keys


def note_owner(text: str, start: int, end: int, plan_no: str) -> str | None:
    """The plan whose note a citation names, as a code like "P04", "R10", "G02" or "W02" (`plan_no` is
    the citing plan's own code), or None for an "its" that refers to no plan named earlier in its
    paragraph."""
    before = text[max(0, start - 40) : start]
    if m := PLAN_BEFORE_RE.search(before):
        return plan_code(m)
    if m := PLAN_AFTER_RE.match(text, end):
        return plan_code(m)
    if ITS_BEFORE_RE.search(before):
        para_start = max((m.end() for m in PARAGRAPH_BREAK_RE.finditer(text, 0, start)), default=0)
        named = list(PLAN_NAME_RE.finditer(text, para_start, start))
        return plan_code(named[-1]) if named else None
    return plan_no


def cited_notes(text: str, plan_no: str) -> list[tuple[str, str]]:
    """(plan number, note key) for every design note the text cites, this plan's first."""
    found: set[tuple[str, str]] = set()
    for pattern in NOTE_REF_RES:
        for m in pattern.finditer(text):
            owner = note_owner(text, m.start(), m.end(), plan_no)
            if owner is None:
                continue
            for key in note_keys(m.group(0) if pattern is NOTE_REF_RES[0] else m.group(1)):
                found.add((owner, key))
    return sorted(found, key=lambda c: (c[0] != plan_no, c[0], note_order(c[1])))


def paragraph_spans(lines: list[str], start: int, end: int) -> list[tuple[int, int]]:
    """(first, stop) line ranges of the paragraphs in lines[start:end], split on blank lines and on
    bullets, so each bullet is its own paragraph."""
    spans: list[list[int]] = []
    open_paragraph = False
    for i in range(start, end):
        if not lines[i].strip():
            open_paragraph = False
        elif BULLET_RE.match(lines[i]) or not open_paragraph:
            spans.append([i, i + 1])
            open_paragraph = True
        else:
            spans[-1][1] = i + 1
    return [(a, b) for a, b in spans]


def indent(line: str) -> int:
    return len(line) - len(line.lstrip())


def with_lists(lines: list[str], spans: list[tuple[int, int]], task_lines: set[int]) -> list[tuple[int, int]]:
    """The spans, each acceptance lead-in (LEAD_IN_RE on its last line) joined to the bulleted list
    it introduces. The list runs on through bullets, blank lines between them allowed: nested under
    the lead-in when it is a bullet itself, at its indent or deeper otherwise. It ends at text that
    is not a bullet, such as a paragraph after a blank line or a heading, at a task marker
    (`task_lines`), at a shallower bullet, or where the next span does not follow in the plan."""
    out: list[tuple[int, int]] = []
    k = 0
    while k < len(spans):
        a, b = spans[k]
        k += 1
        if LEAD_IN_RE.search(lines[b - 1]):
            floor = indent(lines[a]) + (1 if BULLET_RE.match(lines[a]) else 0)
            while k < len(spans):
                c, d = spans[k]
                if (
                    any(line.strip() for line in lines[b:c])
                    or c in task_lines
                    or not BULLET_RE.match(lines[c])
                    or indent(lines[c]) < floor
                ):
                    break
                b, k = d, k + 1
        out.append((a, b))
    return out


def criteria(lines: list[str], spans: list[tuple[int, int]], task_lines: set[int] | None = None) -> list[str]:
    """The spans' paragraphs as text, each acceptance lead-in with its list (`with_lists`)."""
    return ["\n".join(lines[a:b]) for a, b in with_lists(lines, spans, task_lines or set())]


def span_lines(lines: list[str], spans: list[tuple[int, int]], cut: list[tuple[int, int]] = ()) -> list[str]:
    """The spans' lines in order, with one blank line where the plan had a gap between them, or a
    `[…]` line where a range of `cut` (a sibling left out) lies in the gap or after the last."""
    out: list[str] = []
    for k, (a, b) in enumerate(spans):
        if k and any(spans[k - 1][1] <= c < a for c, _ in cut):
            out += ["", "[…]", ""]
        elif k and a > spans[k - 1][1]:
            out.append("")
        out += lines[a:b]
    if spans and any(c >= spans[-1][1] for c, _ in cut):
        out += ["", "[…]"]
    return out


def label_of(line: str) -> str | None:
    """The label a paragraph's first line starts with, as "file", "acce" or "test" (Accept and
    Acceptance are one label, as are Test and Tests), or None."""
    m = LABEL_RE.match(line)
    return m.group(1)[:4].lower() if m else None


def load(root: Path, task_id: str, feature: str | None):
    m = ID_RE.fullmatch(task_id)
    if m is None:
        sys.exit(f"{task_id!r} is not a task ID like P02.T5, P05.T1.a, R04.T3.c, W01.T4.a, G02.T4.c or P14.T54.b.l")
    plan = find_plan(root, m.group(1), m.group(2), feature)
    lines = plan.read_text(encoding="utf-8").splitlines()
    all_markers = markers(lines)
    target = next((mk for mk in all_markers if mk.task_id == task_id), None)
    if target is None:
        ids = [mk.task_id for mk in all_markers]
        known = ", ".join(ids[:60])
        if len(ids) > 60:
            known += f", … and {len(ids) - 60} more (`--list {m.group(1)}{m.group(2)}` prints them all)"
        sys.exit(f"{task_id} not found in {plan.relative_to(root)}. Tasks there: {known}")
    return plan, lines, all_markers, target


def parent_of(task_id: str, all_markers: list[Marker]) -> Marker | None:
    """A subtask's or sub-subtask's task (P14.T54 for P14.T54.b and P14.T54.b.l); None for a task."""
    parts = task_id.split(".")
    if len(parts) < 3:
        return None
    return next((mk for mk in all_markers if mk.task_id == ".".join(parts[:2])), None)


def phase_intro(lines: list[str], all_markers: list[Marker], top: Marker) -> tuple[str, list[str]]:
    """The enclosing `### Phase …` or `### Track …` heading of a task heading, and the intro under
    it that binds every task of the phase. Empty when there is no such heading or no intro."""
    tasks = named_section(lines, "tasks")
    if top.level > 6 or tasks is None:
        return "", []
    for i in range(top.line - 1, tasks[0], -1):
        level = heading_level(lines[i])
        if level is None or level >= top.level:
            continue
        if HEADING_TASK_RE.match(lines[i]):
            return "", []
        first = next((mk.line for mk in all_markers if mk.line > i), top.line)
        stop = next((j for j in range(i + 1, first) if heading_level(lines[j]) is not None), first)
        intro = "\n".join(lines[i + 1 : stop]).strip()
        return (lines[i], intro.splitlines()) if intro else ("", [])
    return "", []


def subtasks(lines: list[str], all_markers: list[Marker], parent: Marker, end: int | None = None):
    """A parent task's subtasks, each subtask's own paragraphs (line spans), and the paragraphs
    shared by all of them. A paragraph that starts with a task marker is never shared. A labelled
    paragraph is shared when it says so, and so is everything after it in the last subtask; so is
    everything from the first labelled paragraph after the last subtask whose label no earlier
    subtask uses for a paragraph of its own (P01.T4's
    `Files: … Acceptance: …`, P06.T5's `- **Files:** … **Accept:** …`, P14.T6's `- _Accept:_`),
    or, after a bulleted last subtask, from the first labelled paragraph back at the margin
    (R06.T8's `Files: … Bench: …`). Plans that give each subtask its own labelled paragraphs
    (plan 05) keep the last one's as its own. In a bulleted last subtask, only a label among the
    bullet's own items counts: one nested deeper, under a bullet of its own (P14.T54.b's `_Tests:_`
    under its `_It adds_`), is the subtask's. A sub-subtask is part of its subtask's paragraphs.
    A subtask's sub-subtasks divide it the same way (sub_subtasks()), within `end`.
    """
    parent_end = section_end(lines, parent, all_markers) if end is None else end
    children = [
        mk for mk in all_markers if parent.line < mk.line < parent_end and mk.task_id.rsplit(".", 1)[0] == parent.task_id
    ]
    if not children:
        return parent_end, children, {}, []
    regions = []
    for k, child in enumerate(children):
        stop = children[k + 1].line if k + 1 < len(children) else parent_end
        regions.append(paragraph_spans(lines, child.line, stop))
    shared = {
        span
        for spans in regions
        for span in spans[1:]
        if label_of(lines[span[0]]) and SHARED_RE.search("\n".join(lines[span[0] : span[1]]))
    }
    earlier = {label_of(lines[a]) for spans in regions[:-1] for a, _ in spans[1:]} - {None}
    last = regions[-1]
    # A bulleted subtask ends where the text returns to the margin, so a labelled paragraph there is
    # the parent's whatever labels the subtasks use.
    bullet = BULLET_RE.match(lines[children[-1].line]) is not None
    items = len(re.match(r"\s*(?:[-*]\s+)?", lines[children[-1].line]).group(0))  # the bullet's items' indent
    for k in range(1, len(last)):
        line = lines[last[k][0]]
        label = label_of(line)
        margin = bullet and not line[:1].isspace()
        nested = bullet and indent(line) > items
        if label and (last[k] in shared or not nested and (label not in earlier or margin)):
            shared.update(last[k:])
            break
    # A sub-subtask's paragraphs are its own, never shared.
    inner = [
        (mk.line, section_end(lines, mk, all_markers))
        for mk in all_markers
        if children[0].line < mk.line < parent_end and mk.task_id.count(".") > parent.task_id.count(".") + 1
    ]
    shared = {s for s in shared if not any(a <= s[0] < b for a, b in inner)}
    own = {child.task_id: [s for s in spans if s not in shared] for child, spans in zip(children, regions)}
    return parent_end, children, own, sorted(shared)


def subtask_of(task_id: str, all_markers: list[Marker]) -> Marker | None:
    """A sub-subtask's subtask (P14.T54.b for P14.T54.b.l); None for a task or a subtask."""
    parts = task_id.split(".")
    if len(parts) < 4:
        return None
    return next((mk for mk in all_markers if mk.task_id == ".".join(parts[:3])), None)


def sub_subtasks(lines: list[str], all_markers: list[Marker], sub: Marker | None, task_own: dict):
    """A subtask's sub-subtasks, dividing the subtask's own paragraphs (`task_own[sub]`, as
    subtasks() gives them for its task) as a task's subtasks divide the task: each one's own
    paragraphs, to the next one (the last keeps what follows it, as P14.T51.g.b keeps "the rest of
    this entry", unless a label shares it); the subtask's intro before the first; the paragraphs
    shared by all of them; and each one's lines. All empty for no subtask, or one outside its task."""
    spans = task_own.get(sub.task_id, []) if sub else []
    if not spans:
        return {}, [], [], []
    _, kids, own, shared = subtasks(lines, all_markers, sub, spans[-1][1])
    mine = {a for a, _ in spans}  # a paragraph the task shares is not the subtask's
    own = {k: [s for s in v if s[0] in mine] for k, v in own.items()}
    intro = [s for s in spans if kids and s[0] < kids[0].line]
    ranges = [(kid.line, kids[k + 1].line if k + 1 < len(kids) else spans[-1][1]) for k, kid in enumerate(kids)]
    return own, intro, [s for s in shared if s[0] in mine], ranges


def task_blocks(lines, all_markers, target) -> tuple[list[str], tuple[int, int], tuple[int, int] | None]:
    """The text to show: the phase intro, then for a subtask the parent's intro, the subtask, and
    the parent's paragraphs shared by all subtasks ("Acceptance for T6, and for each subtask",
    "Files (all of T2)", or the labelled paragraphs after the last subtask). A sub-subtask comes
    after its subtask's intro, without its siblings', and before the paragraphs its subtask shares
    among them."""
    end = section_end(lines, target, all_markers)
    parent = parent_of(target.task_id, all_markers)
    heading, intro_lines = phase_intro(lines, all_markers, parent or target)
    phase = [heading, "", *intro_lines, ""] if heading else []
    if parent is None:
        return phase + lines[target.line : end], (target.line, end), None
    parent_end, children, own, shared = subtasks(lines, all_markers, parent)
    sub = subtask_of(target.task_id, all_markers)
    kids, sub_intro, sub_shared, ranges = sub_subtasks(lines, all_markers, sub, own)
    if target.task_id not in own and target.task_id not in kids:
        return phase + lines[target.line : end], (target.line, end), (parent.line, parent_end)
    intro = "\n".join(lines[parent.line : children[0].line]).rstrip().splitlines()
    if sub is None:
        mine = own[target.task_id]
        block = phase + intro + ["", "[…]", ""] + span_lines(lines, mine)
    else:
        mine = kids[target.task_id]
        cut = [r for r in ranges if r[0] != target.line]
        block = phase + intro + ["", "[…]", ""] + span_lines(lines, sub_intro + mine, cut)
        if sub_shared:
            block += ["", "[Shared by all sub-subtasks of " + sub.task_id + "]", ""] + span_lines(lines, sub_shared)
    if shared:
        block += ["", "[Shared by all subtasks of " + parent.task_id + "]", ""] + span_lines(lines, shared)
    return block, (target.line, mine[-1][1]), (parent.line, parent_end)


def acceptance_groups(lines, all_markers, target) -> list[tuple[str, list[str]]]:
    """(label, paragraphs) in plan order: the phase intro, the parent's intro, each subtask's own
    paragraphs (only the target's, for a subtask; for a sub-subtask, its subtask's intro, its own
    and those shared by all its siblings) and the paragraphs shared by all subtasks. Each bullet is its own
    paragraph, except in the list an acceptance lead-in introduces."""
    parent = parent_of(target.task_id, all_markers)
    top = parent or target
    task_lines = {mk.line for mk in all_markers}
    groups = []
    heading, intro_lines = phase_intro(lines, all_markers, top)
    if heading:
        spans = paragraph_spans(intro_lines, 0, len(intro_lines))
        groups.append((f"[{heading.lstrip('#').strip()}, intro]", criteria(intro_lines, spans)))
    _, children, own, shared = subtasks(lines, all_markers, top)
    sub = subtask_of(target.task_id, all_markers)
    kids, sub_intro, sub_shared, _ = sub_subtasks(lines, all_markers, sub, own)
    if not children or (parent is not None and target.task_id not in own and target.task_id not in kids):
        end = section_end(lines, target, all_markers)
        return groups + [(f"[{target.task_id}]", criteria(lines, paragraph_spans(lines, target.line, end), task_lines))]
    intro = paragraph_spans(lines, top.line, children[0].line)
    groups.append((f"[{top.task_id}, intro]", criteria(lines, intro, task_lines)))
    for child in children:
        if sub is not None and child.task_id == sub.task_id:
            groups.append((f"[{child.task_id}, intro]", criteria(lines, sub_intro, task_lines)))
            groups.append((f"[{target.task_id}]", criteria(lines, kids[target.task_id], task_lines)))
            groups.append((f"[Shared by all sub-subtasks of {child.task_id}]", criteria(lines, sub_shared, task_lines)))
        elif parent is None or child.task_id == target.task_id:
            groups.append((f"[{child.task_id}]", criteria(lines, own[child.task_id], task_lines)))
    groups.append((f"[Shared by all subtasks of {top.task_id}]", criteria(lines, shared, task_lines)))
    return groups


def record_files(plan: Path) -> list[Path]:
    """A split plan's record files, by name; none for an inline plan."""
    folder = records_dir(plan)
    return sorted(folder.glob("*.md")) if folder.is_dir() else []


def mentions(root: Path, plan: Path, lines: list[str], task_id: str, span: tuple[int, int], limit: int = 20) -> list[str]:
    """Lines elsewhere in the plan set that name this task: the full ID in any plan or record file,
    and the short form (T6.e, or T6 for a parent) in its own plan and its record files, outside the
    task's own section and its own record files (`--records` prints those). A short form in
    backticks is code (the spectral type `T6`), not a task."""
    short = task_id.split(".", 1)[1]
    short_re = re.compile(r"(?<![\w.`])" + re.escape(short) + r"(?![\w`])")
    full_re = re.compile(re.escape(task_id) + r"(?![\w])")
    own = {record_path(plan, k) for k in task_and_parent(task_id)}
    hits: list[str] = []
    plans = sorted(plan.parent.glob("[0-9][0-9]-*.md"))
    for other in plans + [f for p in plans for f in record_files(p) if f not in own]:
        mine = other == plan or other.parent == records_dir(plan)
        text = lines if other == plan else other.read_text(encoding="utf-8").splitlines()
        for i, line in enumerate(text):
            if other == plan and span[0] <= i < span[1]:
                continue
            if full_re.search(line) or (mine and short_re.search(line)):
                hits.append(f"{other.relative_to(root)}:{i + 1}: {line.strip()[:140]}")
    return hits[:limit] + ([f"… {len(hits) - limit} more"] if len(hits) > limit else [])


def task_and_parent(task_id: str) -> list[str]:
    """The record keys whose records bind a task: its own and, for a subtask, its parent's."""
    key = record_key(task_id)
    parent = ".".join(key.split(".")[:2])
    return [key] if parent == key else [key, parent]


def tasks_intro(lines: list[str], all_markers: list[Marker]) -> str:
    """The Tasks section's text before the first task, without its headings (plan 04's `### Order
    and parallelism`) and stopping at the first heading after the text (plan 06's `### Phase A`)."""
    tasks = named_section(lines, "tasks")
    if tasks is None:
        return ""
    first = next((mk.line for mk in all_markers if mk.line > tasks[0]), tasks[1])
    out: list[str] = []
    for line in lines[tasks[0] + 1 : first]:
        if heading_level(line) is not None:
            if any(o.strip() for o in out):
                break
            continue
        out.append(line)
    return "\n".join(out).strip()


def show_task(root: Path, task_id: str, feature: str | None, context: bool = False) -> None:
    plan, lines, all_markers, target = load(root, task_id, feature)
    rel = plan.relative_to(root)
    block, (start, end), parent_span = task_blocks(lines, all_markers, target)

    print(f"# {task_id} {target.title}".rstrip())
    print(f"Plan: {rel} (task lines {start + 1}–{end})")
    if parent_span:
        print(f"Parent section: lines {parent_span[0] + 1}–{parent_span[1]} (read it for files or tests shared by all subtasks)")
    readme = plan.parent / "README.md"
    if readme.exists():
        print(f"Roadmap: {readme.relative_to(root)}")
    print()

    goal = named_section(lines, "goal")
    print("## Plan header\n")
    print("\n".join(lines[: goal[0] if goal else 12]).rstrip())
    print()

    intro = tasks_intro(lines, all_markers)
    if intro:
        print("## Order and parallelism (from the Tasks intro)\n")
        print(intro)
        print()

    print("## Task\n")
    print("\n".join(block).rstrip())
    print()

    plan_no = task_id[:3]
    notes = {plan_no: (plan, design_notes(lines))}
    cited = []
    for owner, key in cited_notes("\n".join(block), plan_no):
        if owner not in notes:
            # A plan of the citing plan's own set when the prefix matches, else of the prefix's set.
            home = plan.parent if owner[0] == plan_no[0] else plan.parent.parent / PREFIX_SETS.get(owner[0], "")
            other = next(iter(sorted(home.glob(f"{owner[1:]}-*.md"))), None) if home.is_dir() else None
            if other is None:
                continue
            notes[owner] = (other, design_notes(other.read_text(encoding="utf-8").splitlines()))
        if key in notes[owner][1]:
            cited.append((owner, key))
    if cited:
        print("## Design notes cited by the task (this plan's, unless labelled with another plan)\n")
        for owner, key in cited:
            if owner != plan_no:
                name = f"Plan {owner[1:]}" if owner[0] == "P" else owner  # "Plan 14" (galaxy), "R10", "G02"
                print(f"[{name}'s design note {key}, {notes[owner][0].parent.name}/{notes[owner][0].name}]")
            print(notes[owner][1][key])
            print()

    refs = mentions(root, plan, lines, task_id, parent_span or (start, end))
    if refs:
        print("## Mentioned elsewhere (ordering, later checks that depend on this task)\n")
        for ref in refs:
            print(f"- {ref}")
        print()

    if context:
        for title in ("generator version", "risks"):
            span = named_section(lines, title)
            if span:
                print("\n".join(lines[span[0] : span[1]]).rstrip())
                print()
        for key in task_and_parent(task_id):
            path = record_path(plan, key)
            if path.is_file():
                print(f"## Records of {key} ({path.relative_to(root)})\n")
                print(path.read_text(encoding="utf-8").rstrip())
                print()

    print("## Also read\n")
    print("- The plan's Provides and Consumes entries for what this task builds or uses.")
    print("- The brainstorm sections the header lists that this task touches (the brainstorm is the specification).")
    if not context:
        what = "and the task's records (`--records`)" if is_split(plan) else "sections"
        print(f"- The plan's 'Generator version' and 'Risks and open points' {what} (or rerun with --context).")


def cargo_filters(cmd: str) -> tuple[list[str], list[str], list[str]] | None:
    """For `cargo test` or `cargo bench`: the options, the positional test-name filters, and the
    arguments after `--`."""
    try:
        words = shlex.split(re.split(r"\s(?:&&|\|\||\||;)\s", cmd)[0])
    except ValueError:
        return None
    if words[:2] not in (["cargo", "test"], ["cargo", "bench"]):
        return None
    options, filters, rest = words[:2], [], words[2:]
    i = 0
    while i < len(rest):
        if rest[i] == "--":
            return options, filters, rest[i + 1 :]
        if rest[i] in CARGO_VALUE_FLAGS:
            options += rest[i : i + 2]
            i += 2
            continue
        (options if rest[i].startswith("-") else filters).append(rest[i])
        i += 1
    return options, filters, []


def reads_stdin(cmd: str) -> bool:
    """A `grep` or `rg` given a pattern and no file reads standard input."""
    try:
        words = shlex.split(cmd)
    except ValueError:
        return False
    if not words or words[0] not in ("grep", "rg") or {"|", "<"} & set(words):
        return False
    pattern_given, operands, i = False, [], 1
    while i < len(words):
        word = words[i]
        if word in ("-e", "--regexp", "-f", "--file"):
            pattern_given = True
            i += 2
            continue
        if word in GREP_VALUE_FLAGS:
            i += 2
            continue
        if word.startswith("-") and len(word) > 1:
            if words[0] == "grep" and re.fullmatch(r"-[A-Za-z]*[rR][A-Za-z]*|--(?:dereference-)?recursive", word):
                return False  # grep -r searches the working directory
            i += 1
            continue
        operands.append(word)
        i += 1
    return len(operands) < (1 if pattern_given else 2)


def risk_notes(rel: Path, lines: list[str], task_id: str, span: tuple[int, int] | None = None) -> list[str]:
    """Bullets of the plan's Risks and open points (or of `span`, the heading line before it
    excluded: a record file's) that name the task, or, for a subtask, its parent as a whole (for a
    sub-subtask, its subtask and its task as wholes): the whole bullet when its title names it,
    else only the clauses that do."""
    span = span or named_section(lines, "risks")
    if span is None:
        return []
    short = task_id.split(".", 1)[1]
    parts = short.split(".")
    names = [re.escape(short)] + [re.escape(".".join(parts[:n])) + r"(?!\.[a-z])" for n in range(len(parts) - 1, 0, -1)]
    name_re = re.compile(r"(?<![\w.`])(?:" + task_id[:3] + r"\.)?(?:" + "|".join(names) + r")(?![\w`])")
    found = []
    for a, b in paragraph_spans(lines, span[0] + 1, span[1]):
        text = re.sub(r"^[-*]\s+", "", " ".join(" ".join(lines[a:b]).split()))
        clauses = CLAUSE_SPLIT_RE.split(text)  # the first is the bold title, or its first sentence
        title = re.match(r"\*\*.+?\*\*", text)
        if name_re.search(clauses[0]):
            found.append(f"{rel}:{a + 1}: {text}")
        elif hits := [c for c in clauses[1:] if name_re.search(c)]:
            found.append(f"{rel}:{a + 1}: " + (title.group(0) + " … " if title else "") + " … ".join(hits))
    return found


def records_naming(root: Path, plan: Path, lines: list[str], task_id: str) -> list[str]:
    """risk_notes() over the plan's Risks and then each of its record files, by name."""
    found = risk_notes(plan.relative_to(root), lines, task_id)
    for path in record_files(plan):
        text = path.read_text(encoding="utf-8").splitlines()
        # The records start at the first bullet, after the file's header (which names its task).
        first = next((i for i, x in enumerate(text) if BULLET_RE.match(x) and not x[:1].isspace()), len(text))
        found += risk_notes(path.relative_to(root), text, task_id, (first - 1, len(text)))
    return found


def show_acceptance(root: Path, task_id: str, feature: str | None) -> None:
    plan, lines, all_markers, target = load(root, task_id, feature)
    rel = plan.relative_to(root)
    groups = [
        (label, [p for p in paras if ACCEPT_RE.search(p)])
        for label, paras in acceptance_groups(lines, all_markers, target)
    ]
    groups = [(label, hits) for label, hits in groups if hits]
    risks = records_naming(root, plan, lines, task_id)
    print(f"# Acceptance for {task_id} ({rel})\n")
    if not groups:
        print("(no acceptance paragraph found; the roadmap still requires `just ci` green)")
    for label, hits in groups:
        print(label)
        for p in hits:
            print(p.strip())
            print()
    commands = []
    for _, hits in groups:
        for p in hits:
            for cmd in COMMAND_RE.findall(p):
                cmd = " ".join(cmd.split())
                if cmd not in commands:
                    commands.append(cmd)
    multi = {}
    for cmd in commands:
        parsed = cargo_filters(cmd)
        if parsed and len(parsed[1]) > 1:
            options, filters, after = parsed
            multi[cmd] = shlex.join(options + ["--"] + filters + after)
    if commands:
        print("## Commands quoted in the acceptance criteria\n")
        for cmd in commands:
            if cmd in multi:
                print(f"- `{cmd}`  (invalid: more than one filter; run `{multi[cmd]}`)")
            elif reads_stdin(cmd):
                print(f"- `{cmd}`  (no file given; run against the files the plan names)")
            else:
                print(f"- `{cmd}`")
    if multi:
        print("\nNote: cargo takes one positional test-name filter, so a second one is an \"unexpected argument\".")
        print("Several filters go after `--`, where the test harness runs every test that matches any of them.")
    bare = [c for c in commands if re.fullmatch(r"cargo test -p \S+ [\w:]+", c)]
    if bare:
        print("\nNote: a bare filter (`cargo test -p <crate> <name>`) matches test *names*, not files.")
        print("Check that it selects the task's tests; `--test <file>` runs one integration-test file,")
        print("and `--lib <module path>` the unit tests of a module.")
    manual = [p for _, hits in groups for p in hits if re.search(r"by hand|by eye|do not commit|manually", p, re.I)]
    if manual:
        print("\n## Contains manual steps (run them, revert any temporary edit, report the result)")
    if risks:
        if commands or manual or not groups:  # otherwise the last paragraph ended with a blank line
            print()
        where = "Risks and records" if is_split(plan) else "Risks and open points"
        print(f"## {where} naming {task_id} (as-built corrections; they override the task text)\n")
        for note in risks:
            print(f"- {note}")


def show_records(root: Path, task_id: str, feature: str | None) -> None:
    """The task's record file and records (its own, then its parent's, for a subtask), in either
    layout, then the records of other tasks and the Risks bullets that name it."""
    key = record_key(task_id)
    m = ID_RE.fullmatch(key)
    if m is None:
        sys.exit(f"{task_id!r} is not a task ID like P02.T5, P05.T1.a, R04.T3.c, W01.T4.a, G02.T4.c or P14.T54.b.l")
    plan = find_plan(root, m.group(1), m.group(2), feature)
    lines = plan.read_text(encoding="utf-8").splitlines()
    ids = {mk.task_id for mk in task_markers(lines, markers(lines))}
    file_key = record_file_key(key, ids)
    if file_key is None:
        sys.exit(f"{key} has no entry under Tasks in {plan.relative_to(root)}, nor has its parent")
    split = is_split(plan)
    print(f"# Records of {task_id} ({plan.relative_to(root)}, {'split' if split else 'inline'} records)\n")
    path = records_dir(plan) / f"{file_key}.md"
    print(f"Record file: {path.relative_to(root)}" + ("" if path.is_file() else " (not yet made)"))
    if split:
        print("A new record goes at the end of that file; if there is none, append it to the plan's Risks")
        print(f"and run `python3 -I .claude/skills/implement-task/scripts/plan_split.py {plan.relative_to(root)} --write`.")
    else:
        print("This plan is not split: a new record goes at the end of its Risks and open points.")
    print()
    shown: set[str] = set()
    items = [] if split else classified_risks(plan, lines)
    for k in dict.fromkeys([file_key, *task_and_parent(key)[1:]]):
        if split:
            p = records_dir(plan) / f"{k}.md"
            if p.is_file():
                shown.add(str(p.relative_to(root)))
                print(f"## {k}'s records ({p.relative_to(root)})\n")
                print(p.read_text(encoding="utf-8").rstrip())
                print()
        else:
            mine = [it for it in items if it.key == k]
            if mine:
                print(f"## {k}'s records (the Risks bullets filed under it)\n")
                for it in mine:
                    shown.add(f"{plan.relative_to(root)}:{it.start + 1}")
                    print(f"[{plan.relative_to(root)}:{it.start + 1}]")
                    print("\n".join(lines[it.start : it.body_end]))
                    print()
    if split:
        rest = [n for n in records_naming(root, plan, lines, key) if n.split(":", 1)[0] not in shown]
    else:
        rest = [n for n in risk_notes(plan.relative_to(root), lines, key) if ":".join(n.split(":", 2)[:2]) not in shown]
    if rest:
        print(f"## Other records and Risks bullets naming {key}\n")
        for note in rest:
            print(f"- {note}")
    if not shown and not rest:
        print(f"(no records of {key} yet)")


# A subject names a task when it starts with the ID, optionally after a Conventional Commits
# prefix such as `feat(sky): ` or `fix!: `.
CONVENTIONAL_PREFIX = r"^(?:[a-z]+(?:\([^)]*\))?!?: )?"


def commit_subjects(root: Path) -> str:
    try:
        out = subprocess.run(
            ["git", "-C", str(root), "log", "--format=%s"], capture_output=True, text=True, check=True
        )
        return out.stdout
    except (OSError, subprocess.CalledProcessError):
        return ""


def show_list(root: Path, plan_filter: str | None, feature: str | None) -> None:
    log = commit_subjects(root)
    plan_no = None
    if plan_filter:
        m = re.fullmatch(r"([PpRrGgWw]?)(\d{1,2})", plan_filter)
        if m is None:
            sys.exit(f"{plan_filter!r} is not a plan number like P02, R04, G02, W01 or 2")
        plan_no = m.group(2).zfill(2)
        if m.group(1):
            feature = prefix_feature(m.group(1), feature, root)
    found = False
    for plan_set in plan_sets(root, feature):
        files = sorted(plan_set.glob(f"{plan_no}-*.md" if plan_no else "[0-9][0-9]-*.md"))
        for plan in files:
            found = True
            lines = plan.read_text(encoding="utf-8").splitlines()
            if is_split(plan):
                with_records = {f.stem for f in record_files(plan)}
            else:
                with_records = {it.key for it in classified_risks(plan, lines) if it.key}
            print(f"## {plan.relative_to(root)}")
            for mk in task_markers(lines, markers(lines)):
                named = re.search(CONVENTIONAL_PREFIX + re.escape(mk.task_id) + r"(?![\w.])", log, re.M) is not None
                indent = "  " * (mk.task_id.count(".") - 1)  # a subtask by two spaces, a sub-subtask by four
                flag = ("  [commit]" if named else "") + ("  [records]" if mk.task_id in with_records else "")
                print(f"{indent}{mk.task_id}  {mk.title}{flag}")
            print()
    if plan_no and not found:
        sys.exit(f"no plan numbered {plan_no} under docs/agent/plans/*/")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("task_id", nargs="?", help="task ID such as P02.T5, P05.T1.a, R04.T3.c, W01.T4.a, G02.T4.c or P14.T54.b.l")
    parser.add_argument("--acceptance", action="store_true", help="print only the acceptance criteria")
    parser.add_argument("--context", action="store_true", help="also print the Generator version and Risks sections")
    parser.add_argument("--records", action="store_true", help="print the task's records as built and its record file")
    parser.add_argument("--list", nargs="?", const="", metavar="PLAN", help="list tasks, optionally of one plan")
    parser.add_argument("--feature", help="plan set directory under docs/agent/plans/")
    args = parser.parse_args()
    root = repo_root()
    task_id = normalise_id(args.task_id) if args.task_id else None

    if args.list is not None:
        show_list(root, args.list or args.task_id, args.feature)
    elif task_id is None:
        parser.print_help()
    elif args.records:
        show_records(root, task_id, args.feature)
    elif args.acceptance:
        show_acceptance(root, task_id, args.feature)
    else:
        show_task(root, task_id, args.feature, args.context)


if __name__ == "__main__":
    main()

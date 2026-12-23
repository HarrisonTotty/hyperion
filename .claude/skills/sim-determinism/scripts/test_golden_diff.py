#!/usr/bin/env python3
"""Tests for golden_diff.py's two version rules, on temporary git repositories:
`python3 -I -B .claude/skills/sim-determinism/scripts/test_golden_diff.py`.

Standard library and git only. Each test builds a repository holding the two version files and two
goldens, base's `rng/session_streams` (play's, under the generator header alone; ruling L3.5) and
a generator golden of the sim's, commits a change on top and runs the script over that commit.
"""

from __future__ import annotations

import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.dont_write_bytecode = True

SCRIPT = Path(__file__).resolve().parent / "golden_diff.py"

GENERATOR_FILE = "crates/hyperion-base/src/version.rs"
PLAY_FILE = "crates/hyperion-game/src/version.rs"
SESSION_STREAMS = "crates/hyperion-base/tests/golden/rng/session_streams.golden"
GENERATOR_GOLDEN = "crates/hyperion-sim/tests/golden/rng/streams.golden"

# Git without the machine's configuration or hooks, and with a fixed identity.
GIT_ENV = {
    **os.environ,
    "GIT_CONFIG_GLOBAL": os.devnull,
    "GIT_CONFIG_NOSYSTEM": "1",
    "GIT_AUTHOR_NAME": "test",
    "GIT_AUTHOR_EMAIL": "test@example.invalid",
    "GIT_COMMITTER_NAME": "test",
    "GIT_COMMITTER_EMAIL": "test@example.invalid",
}


class Repo:
    """A temporary repository at generator version 36 and play version 1, with both goldens."""

    def __init__(self, root: Path) -> None:
        self.root = root
        self.git("init", "-q", "-b", "main")
        self.versions(generator=36, play=1)
        self.golden(SESSION_STREAMS, generator=36, value=1)
        self.golden(GENERATOR_GOLDEN, generator=36, value=1)
        self.commit("base")

    def git(self, *args: str) -> None:
        subprocess.run(["git", "-C", str(self.root), *args], env=GIT_ENV, check=True,
                       capture_output=True, text=True)

    def write(self, path: str, text: str) -> None:
        file = self.root / path
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(text, encoding="utf-8")

    def versions(self, generator: int, play: int) -> None:
        self.write(GENERATOR_FILE,
                   f"pub const GENERATOR_VERSION: GeneratorVersion = GeneratorVersion::new({generator});\n")
        self.write(PLAY_FILE, f"pub const PLAY_VERSION: PlayVersion = PlayVersion::new({play});\n")

    def golden(self, path: str, generator: int, value: int) -> None:
        """A golden under the generator header alone, as both of these are."""
        self.write(path, f"# generator_version = {generator}\nword 0 = 0x{value:016x}\n")

    def commit(self, message: str) -> None:
        self.git("add", "-A")
        self.git("commit", "-q", "-m", message)

    def diff(self) -> tuple[int, str]:
        """The script's exit status and output over the last commit."""
        proc = subprocess.run([sys.executable, "-I", str(SCRIPT), "--base", "HEAD^", "--head", "HEAD"],
                              cwd=self.root, env=GIT_ENV, capture_output=True, text=True)
        return proc.returncode, proc.stdout + proc.stderr


class SessionStreamsIsPlays(unittest.TestCase):
    """Base's `rng/session_streams` is held to the play rule, a generator golden to the generator's
    (ruling L3.5)."""

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.repo = Repo(Path(self.tmp.name))

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_a_move_with_a_play_version_bump_exits_0(self) -> None:
        self.repo.versions(generator=36, play=2)
        self.repo.golden(SESSION_STREAMS, generator=36, value=2)
        self.repo.commit("the keying moves, PLAY_VERSION 2")
        code, out = self.repo.diff()
        self.assertEqual(code, 0, out)
        self.assertIn("Consistent", out)
        self.assertNotIn("Problem", out)

    def test_a_move_with_neither_bump_exits_1_with_the_play_problem(self) -> None:
        self.repo.golden(SESSION_STREAMS, generator=36, value=2)
        self.repo.commit("the keying moves, no bump")
        code, out = self.repo.diff()
        self.assertEqual(code, 1, out)
        self.assertIn("Play goldens moved but neither PLAY_VERSION nor GENERATOR_VERSION was bumped", out)
        self.assertNotIn("GENERATOR_VERSION was not bumped", out)

    def test_a_move_under_a_generator_bump_alone_is_a_check(self) -> None:
        self.repo.versions(generator=37, play=1)
        self.repo.golden(SESSION_STREAMS, generator=37, value=2)
        self.repo.golden(GENERATOR_GOLDEN, generator=37, value=1)
        self.repo.commit("GENERATOR_VERSION 37, the keying moves")
        code, out = self.repo.diff()
        self.assertEqual(code, 0, out)
        self.assertIn("Check: Play goldens moved under a GENERATOR_VERSION bump alone", out)
        self.assertNotIn("Problem", out)

    def test_a_generator_golden_moved_under_a_play_version_bump_alone_is_a_problem(self) -> None:
        self.repo.versions(generator=36, play=2)
        self.repo.golden(GENERATOR_GOLDEN, generator=36, value=2)
        self.repo.commit("PLAY_VERSION 2, a generator golden moves")
        code, out = self.repo.diff()
        self.assertEqual(code, 1, out)
        self.assertIn("Pinned values changed but GENERATOR_VERSION was not bumped", out)


if __name__ == "__main__":
    unittest.main()

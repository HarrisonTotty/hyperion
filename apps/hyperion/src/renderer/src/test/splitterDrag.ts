/**
 * A drag by the pointer of a dock document's splitter, for the renderer's tests (plan W03, W03.T6).
 */

import type { UserEvent } from "@testing-library/user-event";

/** The first splitter in `page`, Dockview's `.dv-sash`. */
export function splitterIn(page: Document): Element {
  const sash = page.querySelector(".dv-sash");
  if (sash === null) {
    throw new Error("the document's grid has a splitter");
  }
  return sash;
}

/**
 * Drags the first splitter in `page` with `user`'s pointer, set up on `page`, from its press to its
 * release: `move` stands for the pointer's moves, through which Dockview sizes the groups and tells
 * its API nothing, since a test's window lays nothing out to move across.
 */
export async function draggedSplitter(
  user: UserEvent,
  page: Document,
  move: () => void,
): Promise<void> {
  await user.pointer({ keys: "[MouseLeft>]", target: splitterIn(page) });
  move();
  await user.pointer({ keys: "[/MouseLeft]" });
}

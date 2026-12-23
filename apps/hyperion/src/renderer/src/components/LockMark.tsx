import { useContext } from "react";

import { useViewLocked, ViewLockContext } from "../dock/viewLock";

/** What the mark reads while Lock View holds (plan W04, Design note 14). */
export const VIEW_LOCKED = "VIEW LOCKED";

/**
 * Lock View's mark (plan W04, Design note 14, a draft): `VIEW LOCKED` while the view is locked,
 * after the header strip's station title and at the start of a popout's status line.
 *
 * @remarks
 * Upper-case `--text-muted` with no rule: the banner's rule marks modes of operation, and the lock
 * is the station layout's state. It is text, never colour alone, in an `output` mounted once a
 * lock is given (in the main window, as the layout answers) and empty while unlocked, so that each
 * later change is announced. Where none is given, on the development console or before the layout
 * answers, it renders nothing.
 */
export function LockMark() {
  const lock = useContext(ViewLockContext);
  const locked = useViewLocked();
  return lock === null ? null : (
    <output className="lock-mark" aria-label="View lock">
      {locked ? VIEW_LOCKED : ""}
    </output>
  );
}

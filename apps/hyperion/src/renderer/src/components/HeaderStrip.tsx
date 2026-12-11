import { LockMark } from "./LockMark";
import { StatusArea } from "./StatusArea";
import type { StatusAreaState } from "./StatusArea";

interface HeaderStripProps extends StatusAreaState {
  /** The station title: the development console's active display, or the main window's layout. */
  readonly title: string;
}

/**
 * The header strip every surface draws, the development console's and the main window's (plan
 * W01, Design note 14): the ship's name, the station title, Lock View's mark (plan W04), and the
 * status area.
 *
 * @remarks
 * See "Layout" in `docs/frontend/ux-guidelines.md`: the strip never scrolls away and looks
 * identical at every station. The status area, {@link StatusArea}, holds the mode banner, the
 * graphics safe or disabled mode while it lasts (R01.T5.b), beside the link status and never among
 * alerts, the labelled UTC clock and the link status; a popout's status line draws the same (plan
 * W03, Design note 17).
 */
export function HeaderStrip({ title, linkStatus, modeBanner }: HeaderStripProps) {
  return (
    <header className="console__header">
      <div className="console__identity">
        <span className="console__ship">HYPERION</span>
        <h1 className="console__title">{title}</h1>
        <LockMark />
      </div>
      <div className="console__status">
        <StatusArea linkStatus={linkStatus} modeBanner={modeBanner} />
      </div>
    </header>
  );
}

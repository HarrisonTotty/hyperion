import type { ConnectionStatus } from "../lib/connection";
import { GraphicsModeBanner } from "./GraphicsModeBanner";
import { LinkStatus } from "./LinkStatus";
import { UtcClock } from "./UtcClock";

interface HeaderStripProps {
  /** The station title: the development console's active display, or the main window's layout. */
  readonly title: string;
  readonly linkStatus: ConnectionStatus;
  /**
   * A simulation, training, replay or measurement mode the surface is in, which the banner states
   * (`TRAINING`), or `null` in live operation.
   */
  readonly modeBanner: string | null;
}

/**
 * The header strip every surface draws, the development console's and the main window's (plan
 * W01, Design note 14): the ship's name, the station title, and the status area.
 *
 * @remarks
 * See "Layout" in `docs/frontend/ux-guidelines.md`: the strip never scrolls away and looks
 * identical at every station. The status area holds the mode banner, the graphics safe or disabled
 * mode while it lasts (R01.T5.b), beside the link status and never among alerts, the labelled UTC
 * clock and the link status. It reads the graphics status from its context.
 */
export function HeaderStrip({ title, linkStatus, modeBanner }: HeaderStripProps) {
  return (
    <header className="console__header">
      <div className="console__identity">
        <span className="console__ship">HYPERION</span>
        <h1 className="console__title">{title}</h1>
      </div>
      <div className="console__status">
        {modeBanner === null ? null : (
          <output className="console__banner" aria-label="Mode">
            {modeBanner}
          </output>
        )}
        <GraphicsModeBanner />
        <UtcClock />
        <LinkStatus status={linkStatus} />
      </div>
    </header>
  );
}

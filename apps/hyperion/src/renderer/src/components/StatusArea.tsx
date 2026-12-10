import type { ConnectionStatus } from "../lib/connection";
import { GraphicsModeBanner } from "./GraphicsModeBanner";
import { LinkStatus } from "./LinkStatus";
import { ModeBanner } from "./ModeBanner";
import { UtcClock } from "./UtcClock";

/** A part of the status area: the mode banner, the graphics mode banner, `UTC` or the link. */
export type StatusAreaPart = "mode" | "graphics" | "utc" | "link";

/** What the status area shows beyond what it reads from its contexts. */
export interface StatusAreaState {
  readonly linkStatus: ConnectionStatus;
  /**
   * A simulation, training, replay or measurement mode the surface is in, which the banner states
   * (`TRAINING`), or `null` in live operation.
   */
  readonly modeBanner: string | null;
}

/** The status area's props: what it shows, and the parts it leaves out. */
export interface StatusAreaProps extends StatusAreaState {
  /**
   * The parts left out, where a popout's narrow header has given them way (plan W03, Design note
   * 17); none by default, as in the header strip.
   */
  readonly cut?: ReadonlySet<StatusAreaPart>;
}

/** No part left out. */
const NONE: ReadonlySet<StatusAreaPart> = new Set();

/**
 * The status area's parts, in order: the mode banner, the graphics safe or disabled mode while it
 * lasts (R01.T5.b), the labelled UTC clock and the link status (plan W01, Design note 14).
 *
 * @remarks
 * `HeaderStrip` and a popout's `PopoutStatusLine` (plan W03, Design note 17) both draw it, so that
 * the two can't differ; each gives it its own container, and the popout's line may leave out the
 * parts its narrow header gives way. It reads the graphics status from its context. The alert
 * counts join it as they come; W04's lock mark stands beside it, after `HeaderStrip`'s title and
 * at `PopoutStatusLine`'s start (W04, Design note 14).
 */
export function StatusArea({ linkStatus, modeBanner, cut = NONE }: StatusAreaProps) {
  return (
    <>
      {cut.has("mode") ? null : <ModeBanner mode={modeBanner} />}
      {cut.has("graphics") ? null : <GraphicsModeBanner />}
      {cut.has("utc") ? null : <UtcClock />}
      {cut.has("link") ? null : <LinkStatus status={linkStatus} />}
    </>
  );
}

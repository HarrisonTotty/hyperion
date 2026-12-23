import { ControlGlyph } from "../components/ControlGlyph";
import { primaryModifierOf } from "../lib/platform";

/** The props of {@link MoveKeys}. */
export interface MoveKeysProps {
  /** The platform the client runs on, `window.hyperion.platform`. */
  readonly platform: string;
}

/**
 * The keys that start the keyboard's move, as a menu shows them (plan W07, Design note 2):
 * `CTRL+M` on Windows and Linux, and `⌃M` on macOS, where the guide's `CTRL` is the primary
 * modifier, ⌘, so that `CTRL+M` would read as Minimize. The sign is drawn ({@link ControlGlyph}).
 */
export function MoveKeys({ platform }: MoveKeysProps) {
  if (primaryModifierOf(platform) === "ctrl") {
    return "CTRL+M";
  }
  return (
    <>
      <ControlGlyph />M
    </>
  );
}

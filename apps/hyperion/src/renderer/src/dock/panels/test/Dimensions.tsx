import { formatNumber } from "../../../lib/format";

/** What {@link Dimensions} is made with. */
export interface DimensionsProps {
  readonly widthPx: number;
  readonly heightPx: number;
  /** The unit after the pair: `px`, CSS pixels, or `device px`. */
  readonly unit: "px" | "device px";
}

/**
 * `W × H <unit>`, each number right-aligned in a field of its own, so that neither moves the other
 * (`TEST PATTERN`'s sizes, `GPU TEST`'s canvas).
 */
export function Dimensions({ widthPx, heightPx, unit }: DimensionsProps) {
  return (
    <>
      <span className="test-pattern__number">{formatNumber(widthPx, 0)}</span>
      {" × "}
      <span className="test-pattern__number">{formatNumber(heightPx, 0)}</span>
      {` ${unit}`}
    </>
  );
}

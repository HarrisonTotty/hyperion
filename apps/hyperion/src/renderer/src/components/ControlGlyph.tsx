/**
 * The Control key's sign (U+2303, ⌃), drawn because neither B612 nor B612 Mono contains it (plan
 * W07, Design note 2), as `CommandGlyph` draws ⌘.
 *
 * @remarks
 * A chevron pointing up, stroked in the current text colour and sized to the text. The sign is
 * hidden from assistive technology and never typed: its name, "Control+", is read in its place,
 * as `RateChord` reads "Command+". See "Typography" in `docs/frontend/ux-guidelines.md`.
 */
export function ControlGlyph() {
  return (
    <>
      <span className="visually-hidden">Control+</span>
      <svg
        className="glyph glyph--control"
        viewBox="0 0 16 16"
        aria-hidden="true"
        focusable="false"
      >
        <path
          d="M3.5 9L8 4.5L12.5 9"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </>
  );
}

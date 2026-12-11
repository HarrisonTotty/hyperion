/**
 * Text as the development panels set it (plan W02, W02.T3; W05.T6): each code point the B612 faces
 * don't draw as `U+XXXX`, so that no fallback glyph, and no gap, stands for a character.
 */

/**
 * Whether both B612 faces draw `codePoint` as a visible glyph: printable ASCII and Latin-1's upper
 * half (the guide's Typography), less the no-break space and the soft hyphen, which draw nothing.
 */
export function isDrawn(codePoint: number): boolean {
  return (
    (codePoint >= 0x21 && codePoint <= 0x7e) ||
    (codePoint >= 0xa1 && codePoint <= 0xff && codePoint !== 0xad)
  );
}

/** `text` with each code point B612 doesn't draw set as `U+XXXX` (`U+0142`), the space kept. */
export function drawnText(text: string): string {
  return Array.from(text, (character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return codePoint === 0x20 || isDrawn(codePoint)
      ? character
      : `U+${codePoint.toString(16).toUpperCase().padStart(4, "0")}`;
  }).join("");
}

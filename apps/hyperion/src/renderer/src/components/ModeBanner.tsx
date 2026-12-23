interface ModeBannerProps {
  /**
   * A simulation, training, replay or measurement mode the surface is in, which the banner states
   * (`TRAINING`), or `null` in live operation, when none stands.
   */
  readonly mode: string | null;
}

/**
 * The status area's persistent mode banner (see "Layout" in `docs/frontend/ux-guidelines.md`):
 * upper-case `--text` inside a `--text-muted` rule, with no fill and no status colour, so that a
 * mode reads unmistakably apart from live operation. Nothing in live operation.
 */
export function ModeBanner({ mode }: ModeBannerProps) {
  return mode === null ? null : (
    <output className="console__banner" aria-label="Mode">
      {mode}
    </output>
  );
}

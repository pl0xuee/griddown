// The screen-mode icons in the HUD's top row, drawn rather than typed.
//
// They were typographic glyphs — ☀ ☾ ◑ ◉ ⎚ and the quarter-filled circles for
// the moon — on the rule that icons take the button's own ink, never emoji. The
// rule was right; glyphs could not keep it. None of the app's three faces has
// these code points, so each one came from whatever fallback font the platform
// found: ☀ resolved to Noto Color Emoji on Linux (a full-colour sun, U+FE0E or
// not, because no text font there has it), and the geometric shapes came out
// at half the size of a letter, so the night-vision half-moon was a 6px speck.
//
// A 24-unit SVG in currentColor does what the glyphs were meant to: one weight
// and size on every platform, dims with `.off`, brightens with `.on`, and goes
// red under night vision along with everything else.

const svg = (body: string) =>
  `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false" ` +
  `fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" ` +
  `stroke-linejoin="round">${body}</svg>`;

/** Day colours — shown while the map is dark, as what a tap switches to. */
export const ICON_SUN = svg(
  `<circle cx="12" cy="12" r="4"/>` +
    `<path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4` +
    `M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/>`
);

/** Display settings: a large and a small letter, the universal "text size" mark. */
export const ICON_DISPLAY = svg(
  `<path d="M3 19L8.5 5L14 19M5.3 14h6.4"/><circle cx="18" cy="16.2" r="2.8"/><path d="M20.8 13.2V19"/>`
);

/** Night colours — shown while the map is light. */
export const ICON_MOON = svg(`<path d="M19.5 14.6A8 8 0 1 1 9.4 4.5a6.4 6.4 0 0 0 10.1 10.1z"/>`);

/** Night vision off: half lit, the old ◑. */
export const ICON_NIGHTVIS_OFF = svg(
  `<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" stroke="none"/>`
);

/** Night vision on: a filled pupil, the old ◉. */
export const ICON_NIGHTVIS_ON = svg(
  `<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4.4" fill="currentColor" stroke="none"/>`
);

export const ICON_BATTERY = svg(
  `<rect x="2.8" y="7.5" width="16" height="9" rx="2"/><path d="M21.4 10.6v2.8"/>` +
    `<rect x="5.3" y="10" width="5.2" height="4" rx="0.6" fill="currentColor" stroke="none"/>`
);

/**
 * Tonight's moon as a lit disc, for the Sun & moon button.
 *
 * `phase` is SunCalc's: 0 new, 0.25 first quarter, 0.5 full, 0.75 last
 * quarter. The glyph version could only say how MUCH moon (four steps of a
 * filled circle); a drawn terminator also says which side, which is the
 * difference between a moon that will be up in the evening and one that rises
 * after midnight. Lit on the right while waxing, as seen from the northern
 * hemisphere — the only one the map packs cover.
 */
export function moonPhaseIcon(phase: number): string {
  const p = ((phase % 1) + 1) % 1;
  const disc = `<circle cx="12" cy="12" r="8"/>`;
  // Within a day or so of new or full there is nothing for a terminator to
  // show at this size; draw the empty or the full disc outright.
  if (p < 0.03 || p > 0.97) return svg(disc);
  if (Math.abs(p - 0.5) < 0.03) return svg(`<circle cx="12" cy="12" r="8" fill="currentColor"/>`);

  const waxing = p < 0.5;
  // The terminator is a half-ellipse whose horizontal radius shrinks from the
  // full disc to nothing at the quarters and grows again after. cos > 0 is a
  // crescent (it bulges toward the lit limb), cos < 0 a gibbous moon.
  const k = Math.cos(2 * Math.PI * p);
  const rx = (8 * Math.abs(k)).toFixed(2);
  // Lit limb: top to bottom round the right (sweep 1) while waxing, round the
  // left (sweep 0) while waning. Terminator: back up from the bottom, bowing
  // toward the lit limb for a crescent, away from it for a gibbous moon.
  const limb = waxing ? 1 : 0;
  const term = k > 0 === waxing ? 0 : 1;
  const lit =
    `<path d="M12 4A8 8 0 0 ${limb} 12 20A${rx} 8 0 0 ${term} 12 4z" ` +
    `fill="currentColor" stroke="none"/>`;
  return svg(disc + lit);
}

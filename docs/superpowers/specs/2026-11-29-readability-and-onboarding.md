# Readability, colour schemes and first-run navigation

Source: App Store review (5★, "not quite green thumb yet"), 2026-11-29:
> be able to change the font size, and change the color scheme. I like the
> current dark mode … but it can be a little hard to read during the day.

## What the code does today

- **Text size is fixed.** 226 literal `font-size` declarations in
  `src/styles.css`; 126 of them are 11px. There is no user control, and the
  webview ignores iOS Dynamic Type.
- **A day theme exists but nobody will find it, and it is half a theme.**
  - `#theme-toggle` is an unlabelled-looking icon inside More → top row.
  - It only re-styles the *map* (`buildStyle`). Every panel, the menu, the
    collar and the command bar stay dark — exactly the surfaces the reviewer is
    reading.
  - It is not persisted: `let currentTheme = "dark"` (`src/main.ts:497`), so
    it resets on every launch.
- **No first-run guidance.** A fresh install opens on the coarse "US overview"
  map. Nothing says "download your state while you still have signal", which is
  the one thing a new user must do before the grid goes down. Map packs sits in
  the quietest group ("Library") at the bottom of the menu.
- **Menu headings are in-world jargon** ("On the sheet", "Instruments", "Off
  the land", "Viewshed", "Collar") with no plain-language hint.

## Plan

### 1. Display settings (one obvious place)
A **Display** sheet, opened from a clearly labelled "Display" button at the top
of More (replacing the four bare icons' Theme slot). Holds:
- Text size: **Standard / Large / Extra large** (×1.0 / ×1.15 / ×1.3)
- Colours: **Night / Day / Auto** (Auto = day between local sunrise and sunset,
  computed offline with suncalc, which the app already ships)
- Night vision (red) and Battery saver — moved here with a one-line
  explanation each.
All persisted in localStorage (`griddown_textscale`, `griddown_theme`).

### 2. Text size
- Add `--text-scale` on `:root`; mechanically rewrite every
  `font-size: Npx` to `calc(Npx * var(--text-scale))` (the file's own type
  scale stays the source of truth).
- Fixed heights that hold text (`--collar-h`, `--cmdbar-h`, 47 px heights) get
  audited: grow with scale where text would clip, keep 44pt touch minimums.
- MapLibre labels are not touched (map legibility is a separate style
  concern); only app chrome scales.
- Verify at ×1.3 on the phone layout: collar, command bar, every panel header.

### 3. A real Day colour scheme
- `body.day` overrides the ~47 colour tokens with a light palette (dark ink on
  warm off-white, like a printed topo sheet) — contrast checked to WCAG AA.
- Convert the ~112 literal colours outside `:root` to tokens, or give them
  `body.day` overrides where they are map-overlay specific.
- The map's existing light style follows the same switch, so one setting
  changes everything.
- Night vision keeps priority over Day (red always wins at night).

### 4. Easier for new users
- **First-run welcome** (shown once, re-openable from Handbook): three short
  cards — 1) download your state now while you're online, 2) the crosshair:
  every reading is for the point under it, 3) the bottom bar: Find, Get there,
  Plan, Kit, More. Final button goes straight to Map packs.
- **"No map pack yet" nudge**: while on the US overview, a persistent banner
  "Download your state for offline use →" instead of relying on the menu.
- **Plain-language menu**: keep the field-manual tone but add a short subtitle
  under each group heading (e.g. "Instruments — measure, compass, line of
  sight") and rename the opaque ones (Viewshed → "Line of sight").
- Move Map packs out of the bottom "Library" group to near the top until at
  least one pack is installed.

### 5. App review and polish
A focused UX pass (bugs were covered by the v1.2.4 full review):
- Every panel at ×1.3 text and in Day colours (catches clipping and hardcoded
  colours).
- Empty states, error copy and button labels a non-expert would understand.
- Touch target sizes and tap order on phone layout.
- Findings triaged into: fix now / later.

## Order of work
1 → 2 → 3 (settings shell first so 2 and 3 have somewhere to live), then 4,
then 5 as the final pass over everything. Ship as v1.3.0; reply to the review
once it's live.

## Open questions
- Auto colours by sunrise/sunset, or follow the phone's own Light/Dark setting?
- Is renaming jargon (Viewshed, "On the sheet") OK, or is the field-manual
  voice part of the brand?

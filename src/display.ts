import * as SunCalc from "suncalc";

// Display settings: text size and colour scheme, in one panel.
//
// Both came from the same App Store review — "be able to change the font size,
// and change the color scheme … it can be a little hard to read during the
// day". A day theme already existed, but it was an unlabelled icon, it only
// recoloured the map (every panel stayed dark), and it reset to dark on every
// launch. This module owns the choice; main.ts owns what a theme change does
// to the map.

export type TextSize = "standard" | "large" | "xlarge";
export type ColourPref = "night" | "day" | "auto";
export type ResolvedTheme = "dark" | "light";

/** Multiplier applied to every font-size in styles.css via --text-scale. */
export const TEXT_SCALE: Record<TextSize, number> = {
  standard: 1,
  large: 1.15,
  xlarge: 1.3,
};

const TEXT_KEY = "griddown_textsize";
const COLOUR_KEY = "griddown_colours";

type Store = Pick<Storage, "getItem" | "setItem">;

export function loadTextSize(store: Store = localStorage): TextSize {
  const v = store.getItem(TEXT_KEY);
  return v === "large" || v === "xlarge" ? v : "standard";
}

export function loadColourPref(store: Store = localStorage): ColourPref {
  const v = store.getItem(COLOUR_KEY);
  return v === "day" || v === "auto" ? v : "night";
}

/**
 * Is the sun above the horizon here and now?
 *
 * Read from the sun's altitude rather than from today's sunrise and sunset:
 * those are undefined above the Arctic circle in summer and winter, where the
 * altitude still gives the right answer. -0.833° is the altitude SunCalc uses
 * for sunrise itself (refraction plus the sun's radius), so "Auto" flips at
 * the moment the Sun & moon panel says it will.
 */
export function sunIsUp(now: Date, lat: number, lng: number): boolean {
  const altDeg = (SunCalc.getPosition(now, lat, lng).altitude * 180) / Math.PI;
  return altDeg > -0.833;
}

export function resolveTheme(
  pref: ColourPref,
  now: Date,
  where: { lat: number; lng: number }
): ResolvedTheme {
  if (pref === "day") return "light";
  if (pref === "night") return "dark";
  return sunIsUp(now, where.lat, where.lng) ? "light" : "dark";
}

export function applyTextSize(size: TextSize, root: HTMLElement = document.documentElement) {
  root.style.setProperty("--text-scale", String(TEXT_SCALE[size]));
  root.dataset.textsize = size;
}

interface DisplayOpts {
  /** Where "Auto" reads the sun for — the map centre. */
  getWhere: () => { lat: number; lng: number };
  /** Called whenever the resolved theme should change. */
  onTheme: (t: ResolvedTheme) => void;
}

let textSize: TextSize = "standard";
let colourPref: ColourPref = "night";

export function initDisplay(opts: DisplayOpts, store: Store = localStorage) {
  textSize = loadTextSize(store);
  colourPref = loadColourPref(store);
  applyTextSize(textSize);

  const panel = document.getElementById("display-panel");
  const resolveNow = () => resolveTheme(colourPref, new Date(), opts.getWhere());

  const syncButtons = () => {
    // The welcome card carries the same text-size row, so a new user can set
    // it before reading anything small; both rows stay in step.
    document.querySelectorAll<HTMLButtonElement>("[data-textsize]").forEach((b) => {
      b.setAttribute("aria-pressed", String(b.dataset.textsize === textSize));
    });
    panel?.querySelectorAll<HTMLButtonElement>("[data-colours]").forEach((b) => {
      b.setAttribute("aria-pressed", String(b.dataset.colours === colourPref));
    });
    // Night vision and battery saver keep their quick icons in the menu; the
    // switches here forward to those buttons and mirror their state, so there
    // is still exactly one owner of each mode.
    panel?.querySelectorAll<HTMLButtonElement>("[data-mirror]").forEach((b) => {
      const src = document.getElementById(b.dataset.mirror || "");
      b.setAttribute("aria-pressed", src?.getAttribute("aria-pressed") === "true" ? "true" : "false");
    });
    const autoNote = document.getElementById("display-auto-note");
    if (autoNote) {
      autoNote.textContent = document.body.classList.contains("nightvis")
        ? "Night vision is on, so the screen stays red on black. Your choice here takes over when you turn it off."
        : colourPref === "auto"
          ? `Right now: ${resolveNow() === "light" ? "day" : "night"} colours. Switches at sunrise and sunset where the map is centred.`
          : "Auto switches to day colours at sunrise and night colours at sunset.";
    }
  };

  const onClick = (e: Event) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
    if (!btn) return;
    if (btn.dataset.textsize) {
      textSize = btn.dataset.textsize as TextSize;
      store.setItem(TEXT_KEY, textSize);
      applyTextSize(textSize);
    } else if (btn.dataset.colours) {
      colourPref = btn.dataset.colours as ColourPref;
      store.setItem(COLOUR_KEY, colourPref);
      opts.onTheme(resolveNow());
    } else if (btn.dataset.mirror) {
      document.getElementById(btn.dataset.mirror)?.click();
    }
    syncButtons();
  };
  panel?.addEventListener("click", onClick);
  document.getElementById("welcome")?.addEventListener("click", onClick);

  document.getElementById("display-open")?.addEventListener("click", () => {
    syncButtons();
    panel?.classList.remove("hidden");
  });
  document.getElementById("display-close")?.addEventListener("click", () => {
    panel?.classList.add("hidden");
  });

  // Auto has to notice sunset without anyone touching the app. A minute is
  // fine-grained enough to feel exact and costs one trig evaluation.
  window.setInterval(() => {
    if (colourPref === "auto") opts.onTheme(resolveNow());
  }, 60_000);

  // The quick icons in the menu can change night vision or battery saver
  // while this panel is open (the desktop sidebar stays clickable), so follow
  // their state rather than only re-reading it on our own clicks.
  const mirrorObs = new MutationObserver(syncButtons);
  for (const id of ["nightvis-toggle", "battery-toggle"]) {
    const el = document.getElementById(id);
    if (el) mirrorObs.observe(el, { attributes: true, attributeFilter: ["aria-pressed"] });
  }

  syncButtons();
}

/** The theme to start in, before the panel is wired. */
export function initialTheme(where: { lat: number; lng: number }, store: Store = localStorage): ResolvedTheme {
  return resolveTheme(loadColourPref(store), new Date(), where);
}

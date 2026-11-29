import { describe, it, expect } from "vitest";
import {
  TEXT_SCALE,
  applyTextSize,
  loadColourPref,
  loadTextSize,
  resolveTheme,
  sunIsUp,
} from "../src/display";

const store = (init: Record<string, string> = {}) => {
  const m = new Map(Object.entries(init));
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
  };
};

// Denver, on the winter solstice. Sunrise ~07:19 MST (14:19Z), sunset ~16:39
// MST (23:39Z).
const DENVER = { lat: 39.74, lng: -104.99 };
const noonZ = new Date("2026-12-21T19:00:00Z");
const midnightZ = new Date("2026-12-22T07:00:00Z");

describe("saved choices", () => {
  it("default to the look the app always had", () => {
    expect(loadTextSize(store())).toBe("standard");
    expect(loadColourPref(store())).toBe("night");
  });

  it("read back what was saved", () => {
    expect(loadTextSize(store({ griddown_textsize: "xlarge" }))).toBe("xlarge");
    expect(loadColourPref(store({ griddown_colours: "auto" }))).toBe("auto");
  });

  it("fall back on anything unrecognised rather than trusting it", () => {
    expect(loadTextSize(store({ griddown_textsize: "huge" }))).toBe("standard");
    expect(loadColourPref(store({ griddown_colours: "purple" }))).toBe("night");
  });
});

describe("text size", () => {
  it("writes the multiplier styles.css reads", () => {
    const el = document.createElement("div");
    applyTextSize("large", el);
    expect(el.style.getPropertyValue("--text-scale")).toBe(String(TEXT_SCALE.large));
    expect(el.dataset.textsize).toBe("large");
  });

  it("only ever grows the type, never shrinks it below the 11px floor", () => {
    for (const v of Object.values(TEXT_SCALE)) expect(v).toBeGreaterThanOrEqual(1);
  });
});

describe("colours", () => {
  it("Day and Night ignore the sun", () => {
    expect(resolveTheme("day", midnightZ, DENVER)).toBe("light");
    expect(resolveTheme("night", noonZ, DENVER)).toBe("dark");
  });

  it("Auto follows the sun at the map centre", () => {
    expect(resolveTheme("auto", noonZ, DENVER)).toBe("light");
    expect(resolveTheme("auto", midnightZ, DENVER)).toBe("dark");
  });

  it("flips at sunrise, not at some other twilight", () => {
    expect(sunIsUp(new Date("2026-12-21T14:05:00Z"), DENVER.lat, DENVER.lng)).toBe(false);
    expect(sunIsUp(new Date("2026-12-21T14:35:00Z"), DENVER.lat, DENVER.lng)).toBe(true);
  });

  it("still answers where there is no sunrise at all (Arctic summer)", () => {
    // Utqiagvik at local midnight in June: the sun never sets.
    expect(sunIsUp(new Date("2026-06-21T09:00:00Z"), 71.29, -156.79)).toBe(true);
    // And in December it never rises.
    expect(sunIsUp(new Date("2026-12-21T22:00:00Z"), 71.29, -156.79)).toBe(false);
  });
});

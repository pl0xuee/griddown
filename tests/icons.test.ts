import { describe, expect, it } from "vitest";
import { moonPhaseIcon } from "../src/icons";

/** The lit-region path of a phase icon, or null when the disc is drawn whole. */
function litPath(phase: number): string | null {
  const m = moonPhaseIcon(phase).match(/<path d="([^"]+)"/);
  return m ? m[1] : null;
}

describe("moonPhaseIcon", () => {
  it("draws new moon as an empty disc and full moon as a filled one", () => {
    expect(litPath(0)).toBeNull();
    expect(moonPhaseIcon(0)).not.toContain('fill="currentColor"');
    expect(litPath(0.5)).toBeNull();
    expect(moonPhaseIcon(0.5)).toContain('fill="currentColor"');
    // Wraps rather than misreading a phase just past 1.
    expect(moonPhaseIcon(1.01)).toBe(moonPhaseIcon(0.01));
  });

  it("lights the right limb while waxing and the left while waning", () => {
    // The first arc runs top to bottom; sweep 1 goes round the right side.
    expect(litPath(0.1)).toMatch(/^M12 4A8 8 0 0 1 12 20/);
    expect(litPath(0.4)).toMatch(/^M12 4A8 8 0 0 1 12 20/);
    expect(litPath(0.6)).toMatch(/^M12 4A8 8 0 0 0 12 20/);
    expect(litPath(0.9)).toMatch(/^M12 4A8 8 0 0 0 12 20/);
  });

  it("bows the terminator toward the lit limb for a crescent, away for a gibbous moon", () => {
    const term = (p: number) => litPath(p)!.match(/12 20A([\d.]+) 8 0 0 (\d) 12 4z$/)!;
    // Waxing crescent and waning gibbous both come back up round the right.
    expect(term(0.1)[2]).toBe("0");
    expect(term(0.6)[2]).toBe("0");
    expect(term(0.4)[2]).toBe("1");
    expect(term(0.9)[2]).toBe("1");
    // Flat at the quarters, a full half-disc of radius near new and full.
    expect(Number(term(0.25)[1])).toBeCloseTo(0, 1);
    expect(Number(term(0.04)[1])).toBeGreaterThan(7.5);
  });
});

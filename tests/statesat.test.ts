import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { statesAt } from "../src/statesat";
import type { StateEntry } from "../src/states";

const cat: StateEntry[] = JSON.parse(readFileSync("public/states.json", "utf8"));
const abbrs = (lng: number, lat: number) => statesAt(cat, lng, lat).map((s) => s.abbr);

describe("Find my state", () => {
  it("names the state for a point well inside it", () => {
    expect(abbrs(-104.99, 39.74)[0]).toBe("CO"); // Denver
  });

  it("offers every candidate where the boxes overlap, the true one included", () => {
    // Arlington, Virginia sits inside Maryland's bounding box.
    const near = abbrs(-77.1, 38.88);
    expect(near).toContain("VA");
    expect(near).toContain("MD");
  });

  it("finds nothing out at sea", () => {
    expect(abbrs(-40, 30)).toEqual([]);
  });
});

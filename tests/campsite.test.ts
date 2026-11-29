import { describe, it, expect } from "vitest";
import { scoreCamp, distanceToGeometryM } from "../src/campsite";

const base = {
  slopeDeg: 3,
  waterMeters: 300,
  treeCover: true,
  land: "public" as const,
  wetland: false,
};

describe("scoreCamp", () => {
  it("calls a flat, wooded, public spot near water a good camp", () => {
    const r = scoreCamp(base);
    expect(r.verdict).toBe("good");
    expect(r.reasons.join(" ")).toMatch(/flat/i);
  });

  it("always says to avoid a military reservation, whatever else is true", () => {
    const r = scoreCamp({ ...base, land: "military" });
    expect(r.verdict).toBe("avoid");
    expect(r.reasons[0]).toMatch(/military/i);
  });

  it("avoids steep ground even if everything else is ideal", () => {
    const r = scoreCamp({ ...base, slopeDeg: 28 });
    expect(r.verdict).toBe("avoid");
    expect(r.reasons.join(" ")).toMatch(/steep/i);
  });

  it("warns when right on the water (flood & cold air)", () => {
    const r = scoreCamp({ ...base, waterMeters: 10 });
    expect(r.reasons.join(" ")).toMatch(/flood|cold air|back off/i);
    expect(r.verdict).not.toBe("good");
  });

  it("penalises no water within range", () => {
    const dry = scoreCamp({ ...base, waterMeters: null });
    const wet = scoreCamp(base);
    expect(dry.reasons.join(" ")).toMatch(/carry it in|no water/i);
    expect(["fair", "poor"]).toContain(dry.verdict);
    expect(wet.verdict).toBe("good"); // sanity: the only change dropped it
  });

  it("downgrades wetland ground", () => {
    const r = scoreCamp({ ...base, wetland: true });
    expect(r.reasons.join(" ")).toMatch(/wetland/i);
    expect(r.verdict).not.toBe("good");
  });

  it("notes missing terrain instead of guessing flatness", () => {
    const r = scoreCamp({ ...base, slopeDeg: null });
    expect(r.reasons.join(" ")).toMatch(/no terrain/i);
  });

  it("flags unknown land ownership as a thing to verify", () => {
    const r = scoreCamp({ ...base, land: "unknown" });
    expect(r.reasons.join(" ")).toMatch(/private|ownership|verify/i);
  });
});

describe("scoreCamp — a partial search for water", () => {
  // Zoomed in, the search only sees what's on screen. "No water within about
  // 2 miles" was then said about a creek just off the edge.
  it("does not claim 2 miles when it searched a few hundred feet", () => {
    const r = scoreCamp({ ...base, waterMeters: null, searchedMeters: 300 });
    const said = r.reasons.join(" ");
    expect(said).not.toMatch(/2 miles/);
    expect(said).toMatch(/on screen/);
  });

  it("still says carry water when the full radius was searched", () => {
    const r = scoreCamp({ ...base, waterMeters: null, searchedMeters: 3000 });
    expect(r.reasons.join(" ")).toMatch(/2 miles/);
  });
});

describe("distanceToGeometryM", () => {
  const lat = 44;
  const lng = -121;
  const dLng = 1000 / (111320 * Math.cos((lat * Math.PI) / 180)); // ≈ 1 km

  it("measures to the line, not its far-apart vertices", () => {
    // A straight river reach 2 km long passing 100 m north of the point.
    const dLat = 100 / 110574;
    const d = distanceToGeometryM(
      { type: "LineString", coordinates: [[lng - dLng, lat + dLat], [lng + dLng, lat + dLat]] },
      lng,
      lat
    );
    expect(d).toBeGreaterThan(95);
    expect(d).toBeLessThan(105);
  });

  it("measures to a point geometry", () => {
    const d = distanceToGeometryM({ type: "Point", coordinates: [lng + dLng, lat] }, lng, lat);
    expect(d).toBeGreaterThan(990);
    expect(d).toBeLessThan(1010);
  });

  it("is zero standing inside a lake, not the distance to its shore", () => {
    const dLat = 2000 / 110574;
    const ring = [
      [lng - 2 * dLng, lat - dLat], [lng + 2 * dLng, lat - dLat],
      [lng + 2 * dLng, lat + dLat], [lng - 2 * dLng, lat + dLat], [lng - 2 * dLng, lat - dLat],
    ];
    expect(distanceToGeometryM({ type: "Polygon", coordinates: [ring] }, lng, lat)).toBe(0);
    expect(distanceToGeometryM({ type: "MultiPolygon", coordinates: [[ring]] }, lng, lat)).toBe(0);
    // Outside it, still the distance to the shore.
    const out = distanceToGeometryM({ type: "Polygon", coordinates: [ring] }, lng + 3 * dLng, lat);
    expect(out).toBeGreaterThan(990);
    expect(out).toBeLessThan(1010);
  });

  it("is infinite for no geometry", () => {
    expect(distanceToGeometryM(null, lng, lat)).toBe(Infinity);
  });
});

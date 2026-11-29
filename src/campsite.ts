// Camp check — is this a good spot to camp?
//
// Scores the ground under the crosshair from what the map and terrain already
// know: how flat it is (DEM slope), how far the nearest water is, whether
// there's tree cover, and whose land it is. Pure scoring so it can be tested;
// main.ts gathers the inputs from the map. Tested in tests/campsite.test.ts.

export type CampVerdict = "good" | "fair" | "poor" | "avoid";

export interface CampInputs {
  /** Ground slope in degrees, or null if there's no terrain for this pack. */
  slopeDeg: number | null;
  /** Metres to the nearest water, or null if none was found nearby. */
  waterMeters: number | null;
  /** Is the spot in forest/woods (shelter + firewood)? */
  treeCover: boolean;
  /** Land ownership as far as the basemap knows. */
  land: "public" | "military" | "unknown";
  /** Is the spot in mapped wetland? */
  wetland: boolean;
  /**
   * Radius actually searched for water, in metres, when it is less than the
   * ~2 miles the "no water" verdict claims. The search can only see what the
   * map has drawn on screen, and zoomed in that can be a few hundred metres —
   * "no water within 2 miles" was then said about a creek just off the edge.
   */
  searchedMeters?: number;
}

export interface CampResult {
  verdict: CampVerdict;
  reasons: string[]; // plain-language, best first
}

/** Short distances in feet, longer ones in miles.
 *
 *  The thresholds this module scores against stay in metres — they come from the
 *  DEM and the water layer, and comparing in the unit the data arrives in is one
 *  fewer conversion to get wrong. Only what the reader is told converts, and it
 *  converts to imperial because that is the unit every other readout in this app
 *  uses: the collar's elevation, route distances, the viewshed radius. This card
 *  was the one place still quoting metres and kilometres at the user. */
function dist(m: number): string {
  const ft = m * 3.28084;
  if (ft < 1000) return `${Math.round(ft).toLocaleString()} ft`;
  const mi = m / 1609.344;
  return `${mi < 10 ? mi.toFixed(1) : Math.round(mi).toLocaleString()} mi`;
}

export function scoreCamp(i: CampInputs): CampResult {
  const reasons: string[] = [];
  let score = 0;
  let hardAvoid = false;

  // --- Gates that override the score ---
  if (i.land === "military") {
    hardAvoid = true;
    reasons.push("On a military reservation — do not camp here.");
  }
  if (i.slopeDeg != null && i.slopeDeg > 20) {
    hardAvoid = true;
    reasons.push(`Steep ground (${Math.round(i.slopeDeg)}°) — no flat spot to lie down.`);
  }
  if (i.wetland) {
    score -= 3;
    reasons.push("Mapped wetland — wet, buggy, and prone to flooding.");
  }

  // --- Slope ---
  if (i.slopeDeg == null) {
    reasons.push("No terrain data here — check the ground is flat yourself.");
  } else if (i.slopeDeg <= 5) {
    score += 2;
    reasons.push(`Flat ground (${Math.round(i.slopeDeg)}°) — good for a tent.`);
  } else if (i.slopeDeg <= 12) {
    score += 1;
    reasons.push(`Gently sloped (${Math.round(i.slopeDeg)}°) — sleep with your head uphill.`);
  } else if (i.slopeDeg <= 20) {
    score -= 1;
    reasons.push(`Noticeably sloped (${Math.round(i.slopeDeg)}°) — water would run through camp.`);
  }

  // --- Water proximity: close is convenient, too close floods and chills ---
  // The full search reaches ~3 km; anything short of that (allowing for
  // rounding) is a partial look, and is reported as one without the penalty —
  // not having looked is not evidence of a dry camp.
  const partial = i.searchedMeters != null && i.searchedMeters < 2800;
  if (i.waterMeters == null && partial) {
    reasons.push(
      `No mapped water within ${dist(i.searchedMeters!)} — only what's on screen was searched. Zoom out and check again to look further.`
    );
  } else if (i.waterMeters == null) {
    score -= 1;
    reasons.push("No water within about 2 miles — you'd have to carry it in.");
  } else if (i.waterMeters < 30) {
    score -= 1;
    reasons.push("Right on the water — risk of flooding, cold air, and bugs; back off 200–300 ft.");
  } else if (i.waterMeters <= 800) {
    score += 2;
    reasons.push(`Water about ${dist(i.waterMeters)} away — close enough to fetch, far enough to be dry.`);
  } else if (i.waterMeters <= 3000) {
    reasons.push(`Nearest water is roughly ${dist(i.waterMeters)} — a hike, but reachable.`);
  } else {
    score -= 1;
    reasons.push(`Nearest water is over 2 miles away — plan to carry it in.`);
  }

  // --- Cover ---
  if (i.treeCover) {
    score += 1;
    reasons.push(
      "Tree cover for shelter, shade, and firewood — look up before you pitch: standing dead trees and hanging limbs fall in the night and kill people in their sleep."
    );
  } else {
    reasons.push("Open ground — exposed to wind; pitch behind what break you can find.");
  }

  // --- Land ---
  if (i.land === "public") {
    score += 1;
    reasons.push("On public land — camping is likely allowed, but check local rules.");
  } else if (i.land === "unknown") {
    reasons.push("Land ownership unknown here — could be private; verify before you settle in.");
  }

  let verdict: CampVerdict;
  if (hardAvoid) verdict = "avoid";
  else if (score >= 4) verdict = "good";
  else if (score >= 1) verdict = "fair";
  else verdict = "poor";

  return { verdict, reasons };
}

/**
 * Metres from a point to the nearest part of a GeoJSON geometry — to its
 * lines, not just its vertices.
 *
 * Measuring to the nearest vertex overstated the distance on mapped rivers,
 * whose vertices can be hundreds of metres apart on a straight reach: standing
 * beside the middle of one read as a long walk to water. Uses a local flat
 * projection around the point, which is exact enough over the few kilometres
 * the camp check searches.
 */
export function distanceToGeometryM(
  geom: { type: string; coordinates?: unknown } | null | undefined,
  lng: number,
  lat: number
): number {
  if (!geom || geom.coordinates == null) return Infinity;
  const kx = 111320 * Math.cos((lat * Math.PI) / 180);
  const ky = 110574;
  const px = (c: number[]) => (c[0] - lng) * kx;
  const py = (c: number[]) => (c[1] - lat) * ky;
  let best = Infinity;
  const point = (c: number[]) => {
    const d = Math.hypot(px(c), py(c));
    if (d < best) best = d;
  };
  const line = (cs: number[][]) => {
    if (cs.length === 1) point(cs[0]);
    for (let i = 1; i < cs.length; i++) {
      const ax = px(cs[i - 1]), ay = py(cs[i - 1]);
      const bx = px(cs[i]), by = py(cs[i]);
      const dx = bx - ax, dy = by - ay;
      const len2 = dx * dx + dy * dy;
      // Projection of the origin onto the segment, clamped to its ends.
      const t = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
      const d = Math.hypot(ax + t * dx, ay + t * dy);
      if (d < best) best = d;
    }
  };
  // Standing inside a lake is distance 0, not the distance to its shore —
  // otherwise the middle of a big polygon reads as "far from water". Ray-cast
  // against the outer ring; holes (islands) are ignored, so an island counts
  // as next to water, which it is.
  const inside = (ring: number[][]) => {
    let odd = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = px(ring[i]), yi = py(ring[i]);
      const xj = px(ring[j]), yj = py(ring[j]);
      if (yi > 0 !== yj > 0 && 0 < ((xj - xi) * (0 - yi)) / (yj - yi) + xi) odd = !odd;
    }
    return odd;
  };
  const c = geom.coordinates as any;
  if (geom.type === "Polygon" && c[0] && inside(c[0])) return 0;
  if (geom.type === "MultiPolygon" && c.some((poly: number[][][]) => poly[0] && inside(poly[0]))) return 0;
  switch (geom.type) {
    case "Point": point(c); break;
    case "MultiPoint": c.forEach(point); break;
    case "LineString": line(c); break;
    case "MultiLineString":
    case "Polygon": c.forEach(line); break;
    case "MultiPolygon": c.forEach((poly: number[][][]) => poly.forEach(line)); break;
  }
  return best;
}

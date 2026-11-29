import type { StateEntry } from "./states";

/**
 * The states that might contain a point, smallest first. Only bounding boxes
 * are shipped, and they overlap along every border — Arlington, Virginia is
 * inside Maryland's box — so this returns every candidate and lets the person
 * pick, rather than confidently naming the wrong state.
 */
export function statesAt(cat: StateEntry[], lng: number, lat: number): StateEntry[] {
  const area = (s: StateEntry) => (s.bbox[2] - s.bbox[0]) * (s.bbox[3] - s.bbox[1]);
  return cat
    .filter((s) => {
      const [w, so, e, n] = s.bbox;
      return lng >= w && lng <= e && lat >= so && lat <= n;
    })
    .sort((a, b) => area(a) - area(b));
}

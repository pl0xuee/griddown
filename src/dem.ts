import * as maplibregl from "maplibre-gl";
import mlcontour from "maplibre-contour";
import { loadElevationGrid as loadGrid, tileXf, tileYf, pixelAt } from "./demgrid";

export type { ElevationGrid, DemTileSource } from "./demgrid";

// Local-DEM sources: drive hillshade + on-the-fly contours (main.ts) and
// point/path elevation sampling (coordinate readout, measure profile).
//
// There can be more than one DEM root now: the bundled region's pyramid under
// /public/dem, plus a per-state pyramid downloaded into app-data (served via
// the asset protocol). Each root gets its own DemSource (they register
// distinct maplibre protocols, keyed by id); `current` is whichever the
// active map uses, and everything else reads through it.

const origin = window.location.origin;
const BUNDLED_URL = `${origin}/dem/{z}/{x}/{y}.png`;

const sources = new Map<string, InstanceType<typeof mlcontour.DemSource>>();

function getSource(url: string, id: string) {
  let s = sources.get(url);
  if (!s) {
    s = new mlcontour.DemSource({
      url,
      encoding: "terrarium",
      maxzoom: 12,
      worker: false,
      id,
    });
    s.setupMaplibre(maplibregl);
    sources.set(url, s);
  }
  return s;
}

let current = getSource(BUNDLED_URL, "dem");
let currentUrl = BUNDLED_URL;

/**
 * Point the DEM machinery at a different tile root (a downloaded state's
 * terrain), or back at the bundled region with null. `id` must be unique per
 * root and stable across calls (it names the maplibre protocol).
 */
export function setDemRoot(url: string | null, id: string) {
  currentUrl = url ?? BUNDLED_URL;
  current = url ? getSource(url, id) : getSource(BUNDLED_URL, "dem");
}

/** Raster-dem tile URL template for the active DEM root. */
export function demTiles(): string {
  return currentUrl;
}

/** Contour-protocol URL for the active DEM root (see mlcontour docs). */
export function demContourUrl(options: Parameters<typeof current.contourProtocolUrl>[0]): string {
  return current.contourProtocolUrl(options);
}

// Sample the DEM at a lng/lat and return meters (null if no tile/data there).
export async function sampleElevationM(lng: number, lat: number): Promise<number | null> {
  const z = 12;
  const n = 2 ** z;
  const xf = tileXf(lng, n);
  const yf = tileYf(lat, n);
  try {
    // Wrap x like loadElevationGrid does: lng 180 is tile n, which does not exist.
    const tx = ((Math.floor(xf) % n) + n) % n;
    const tile = await current.getDemTile(z, tx, Math.floor(yf));
    return pixelAt(tile, xf, yf);
  } catch {
    return null;
  }
}

/** Bulk-sample the ACTIVE DEM root over a bbox. See demgrid.ts for the why. */
export function loadElevationGrid(
  bounds: { west: number; south: number; east: number; north: number },
  z = 12
) {
  // Pin the root now: setDemRoot may fire while we await.
  return loadGrid(current, bounds, z);
}

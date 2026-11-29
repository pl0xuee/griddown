/// <reference types="vite/client" />
import * as maplibregl from "maplibre-gl";
import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import "maplibre-gl/dist/maplibre-gl.css";
// MapLibre 6 runs its tile parsing in a module worker and finds that worker's
// file next to its own module at runtime. Bundled, its module is part of ours
// and the file is not beside it, so the map would never load a tile. `?worker&url`
// has Vite build the worker as its own chunk — transpiled to the same target as
// the app (vite.config.ts), which matters: the worker uses class static blocks
// that iOS 15's WebKit cannot parse untranspiled — and hands back its URL.
import mapWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
maplibregl.setWorkerUrl(mapWorkerUrl);

// UI typefaces, bundled rather than linked. The app's CSP is `font-src 'self'
// data:`, so a webfont CDN could not load even with a signal; and the point of
// this app is that it works with no signal at all. Latin subsets only — six
// woff2 files, ~120 KB, against state packs measured in gigabytes.
//
// Three roles, and only three: Archivo Narrow letters the collar and labels,
// Public Sans carries prose, IBM Plex Mono is reserved for measured values.
// See the type-role comment at the top of styles.css.
import "@fontsource/archivo-narrow/latin-500.css";
import "@fontsource/archivo-narrow/latin-600.css";
import "@fontsource/public-sans/latin-400.css";
import "@fontsource/public-sans/latin-600.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import { Protocol } from "pmtiles";
import { layers, namedFlavor } from "@protomaps/basemaps";
import { demTiles, demContourUrl, setDemRoot, sampleElevationM } from "./dem";
import { initStateLibrary, setMvumListener, type SwitchTarget } from "./states";
import { initMvum } from "./mvum";
import { initMesh } from "./mesh";
import { initHandbook, openHandbook } from "./handbook";
import { likelyFish, FISHABLE_KINDS } from "./fish";
import { likelyForage, plantHazard } from "./forage";
import { landInfo, type LandInfo } from "./publicland";
import { seasonReport } from "./season";
import { scoreCamp, distanceToGeometryM, type CampInputs } from "./campsite";
import { nearbyLakes, lakeNameNear, clearLakesCache, type Lake } from "./lakes";
import { esc } from "./esc";
import { initSky, refreshSkyIcon } from "./sky";
import { initWaypoints } from "./waypoints";
import { initMeasure } from "./measure";
import { dropGotoPin } from "./goto";
import { initSearch, resetPlaceIndex } from "./search";
import { initRoute } from "./route";
import { clearShownPlan, hasShownPlan, initPlan } from "./planpanel";
import { initKit } from "./kitpanel";
import { initUpdater } from "./updater";
import { initVersion } from "./version";
import { initPanels, closeAllPanels, anyPanelOpen } from "./panels";

/** Set by start(); called whenever a panel opens or closes so the on-map
 *  controls can decide whether they are still the thing you would reach for. */
let onPanelChange: (() => void) | null = null;
import { initPlantPanel, openPlant, openPlants, findPlant } from "./plantpanel";
import { initReadiness } from "./readiness";
import { initPrint } from "./print";
import { fmtMgrs } from "./paper";
import { initCompass, headingFrom, shortestTurn } from "./compass";
import { declination, magneticToTrue, formatDeclination, modelValidFor } from "./geomag";
import { getFix, getFixFast, type GeoFix } from "./geoloc";
import { haversine } from "./geo";
import { initViewshed } from "./viewshed";
import { keepMapSized } from "./mapsize";
import { forward as mgrsForward } from "mgrs";
import { toast } from "./toast";
import { ICON_BATTERY, ICON_DISPLAY, ICON_NIGHTVIS_OFF, ICON_NIGHTVIS_ON } from "./icons";
import { initDisplay, initialTheme, type ResolvedTheme } from "./display";
import { initCautions } from "./caution";

// A silent failure must never look like a blank map: surface any uncaught
// error on the HUD status line, where it can actually be reported.
// The status line does double duty: normally it reports connectivity, but it is
// also the only place an uncaught error or the overview-pack notice can be seen.
// Those outrank connectivity and must survive an `online`/`offline` event —
// which on a phone in the field fires routinely — so they are held here and
// re-rendered rather than being overwritten the next time the radio flaps.
let stickyStatus: string | null = null;

function setStickyStatus(msg: string | null) {
  stickyStatus = msg;
  refreshNetStatus();
}

function surfaceError(msg: string) {
  const dot = document.getElementById("net-dot");
  stickyStatus = `ERROR: ${msg}`.slice(0, 120);
  const label = document.getElementById("net-label");
  if (label) label.textContent = stickyStatus;
  if (dot) dot.className = "dot";
  console.error("[griddown]", msg);
}
window.addEventListener("error", (e) => surfaceError(e.message || String(e.error)));
window.addEventListener("unhandledrejection", (e) =>
  surfaceError(e.reason instanceof Error ? e.reason.message : String(e.reason))
);

// --- Register the pmtiles:// protocol so MapLibre can read a local .pmtiles file ---
//
// Leave `metadata` off. With `new Protocol({ metadata: true })` the archive's
// own `attribution` string goes into the TileJSON, and MapLibre renders it as
// HTML through DOM.sanitize. That sanitizer had a bypass (GHSA-jrc7-96c5-q579,
// fixed in MapLibre 6.4.1, which this app now runs), and "Import a pack from a
// file" accepts any .pmtiles, so that string is attacker-controlled. Fixed is
// not the same as never again: without metadata, the only attribution MapLibre
// sees is the constants in buildStyle(), and a sanitizer bug cannot matter.
const protocol = new Protocol();
maplibregl.addProtocol("pmtiles", protocol.tile);

// All assets are served locally from /public — nothing here touches the internet.
const origin = window.location.origin;

// The active region (basemap file + starting view) is loaded from a local,
// gitignored region.json so no specific location is baked into the code.
interface Region {
  name: string;
  pmtiles: string;
  center: [number, number];
  zoom: number;
}
/**
 * `configured` distinguishes a fresh install from a broken one.
 *
 * A released build ships with no region.json and no bundled basemap — the map
 * data is far too large to bundle, and you pick your own state in-app. Without
 * this flag that state is indistinguishable from a working install whose
 * basemap has gone missing, and a first-time user is greeted by an error about
 * a file they were never supposed to have.
 */
async function loadRegion(): Promise<Region & { configured: boolean }> {
  try {
    const r = await fetch(`${origin}/region.json`, { cache: "no-store" });
    if (r.ok) return { ...((await r.json()) as Region), configured: true };
  } catch {
    /* fall through to generic default */
  }
  return {
    // The bundled whole-US basemap at low zoom, ~11 MB. A fresh install has no
    // state pack — correctly, since one is hundreds of megabytes — and used to
    // open on an empty screen with a notice over it, which reads as broken. This
    // is a real map, just a coarse one: enough to see the country, orient
    // yourself and find the state you want to download.
    // Named for what it is. This is the line under the GRIDDOWN title in the
    // menu, so "GridDown" here put the brand twice in a row and told you
    // nothing; it is also the default title of a printed sheet.
    name: "US overview",
    pmtiles: "starter.pmtiles",
    center: [-98.58, 39.83],
    zoom: 4,
    configured: false,
  };
}

// Assigned once the region config is loaded (see start() at the bottom).
let PMTILES_URL = "";
/** The active pack's URL without the pmtiles:// prefix — for direct PMTiles
 *  reads (place search, lakes), the same form initSearch/initRoute use. */
const packUrl = () => PMTILES_URL.replace(/^pmtiles:\/\//, "");

// Which downloaded pack is on screen (""=the bundled region). The Forest
// Service overlay is stored per pack, so it has to follow this.
let activePackAbbr = "";

// True while the HUD is showing "No map yet"; cleared once a pack loads.
let noMapNotice = false;

/** Show or retract the start-here prompts (map banner, first menu item). One
 *  body class drives both, so they cannot disagree about whether a state is
 *  installed. */
function setNoPack(on: boolean) {
  document.body.classList.toggle("no-pack", on);
  document.getElementById("nopack-banner")?.classList.toggle("hidden", !on);
}

type ThemeName = "dark" | "light";

const THEME = {
  dark: {
    flavor: "dark" as const,
    sprite: "dark",
    forest: "#f2a53a",
    forestCasing: "#120c02",
    trail: "#5fe05f",
    trailCasing: "#06180a",
    label: "#ffe6b0",
    trailLabel: "#c9ffca",
    halo: "#0a0a0a",
    contour: "#b79b6e",
    contourHalo: "#0a0a0a",
    hillHighlight: "#5a6a54",
    hillShadow: "#000000",
    bg: "#111317",
  },
  light: {
    flavor: "light" as const,
    sprite: "light",
    forest: "#8a5a2b",
    forestCasing: "#ffffff",
    trail: "#1f7a1f",
    trailCasing: "#ffffff",
    label: "#5a3a12",
    trailLabel: "#12550f",
    halo: "#ffffff",
    contour: "#9a7b4f",
    contourHalo: "#ffffff",
    hillHighlight: "#ffffff",
    hillShadow: "#5a5346",
    bg: "#e9e5dc",
  },
};

const TRAIL_KINDS = ["path", "footway", "bridleway", "steps"];

// Survival-resource overlays, filtered from the POIs layer by OSM `kind`.
const RESOURCE_CATS: Record<string, { color: string; kinds: string[] }> = {
  shelter: {
    color: "#e0a33a",
    kinds: ["shelter", "wilderness_hut", "alpine_hut", "lean_to", "cabin", "hut",
      "camp_site", "caravan_site", "ranger_station"],
  },
  medical: {
    color: "#ff6a6a",
    kinds: ["hospital", "clinic", "doctors", "pharmacy", "chemist", "first_aid"],
  },
  fuel: {
    color: "#b98cff",
    kinds: ["fuel", "gas", "charging_station", "hardware", "supermarket",
      "convenience", "marketplace"],
  },
  emergency: {
    color: "#ff4d4d",
    kinds: ["police", "fire_station", "ranger_station", "hospital"],
  },
};

// Parsed defensively: this runs at module scope, so a corrupt value would throw
// before start() and the app would never boot again — with no way to recover
// short of clearing storage by hand. A lost overlay preference is nothing.
let activeResources = new Set<string>(
  (() => {
    try {
      const v = JSON.parse(localStorage.getItem("griddown_resources") || "[]");
      // Filter to real category names: a build between the chip-row merge and
      // its fix could have persisted a nameless "" entry, which matches no
      // layer and would light every chip up as "on".
      return Array.isArray(v) ? (v as string[]).filter((k) => k && k in RESOURCE_CATS) : [];
    } catch {
      return [];
    }
  })()
);

// Public-land overlay: where you can legally be — and where you really can't.
// Both come from the basemap's `landuse` polygons, so it works fully offline
// in every downloaded pack.
let publicLandOn = localStorage.getItem("griddown_publicland") === "1";
// Fishing overlay: emphasise fishable water and let a tap identify the water
// and its likely catch (see fish.ts). All from the basemap `water` layer, so it
// works offline in every downloaded pack.
let fishingOn = localStorage.getItem("griddown_fishing") === "1";
// Still water worth tinting so lakes read as a surface, not just a shoreline.
// Excludes the non-fishable kinds (ditch, drain, fountain, swimming_pool).
const STILL_FISH = ["water", "lake", "reservoir", "pond", "basin", "lagoon"];
// Drinking-water sources (springs, wells) — folded into the Fishing overlay so
// it shows where to fish AND where to find drinkable water. (Was a separate
// "Water" chip; the data is the same POI kinds.)
const WATER_SOURCE_KINDS = ["drinking_water", "water_point", "spring", "water_well", "well", "water_tap"];

// Wild-food overlay: land that might feed you (see forage.ts). Split into the
// wild ground (woods, brush, meadow — forage + game) and cultivated ground
// (farmland, orchard, vineyard — crops + fruit), tinted differently.
let wildfoodOn = localStorage.getItem("griddown_wildfood") === "1";
const FORAGE_WILD = ["forest", "wood", "scrub", "meadow", "grassland", "grass", "wetland"];
const FORAGE_CROP = ["farmland", "farmyard", "orchard", "vineyard"];
// Strongly protected: parks, designated protected areas, reserves. US national
// forests are often tagged as plain landuse=forest in OSM (kind "forest"), so
// they get their own, fainter class — shown, but ownership varies.
const PUBLIC_KINDS = ["national_park", "protected_area", "nature_reserve", "park"];
const FOREST_KINDS = ["forest", "wood"];
const MILITARY_KINDS = ["military", "naval_base", "airfield"];

/** Shading fills — inserted under roads/labels so they tint land, not text. */
function publicLandFills(themeName: ThemeName): any[] {
  const dark = themeName === "dark";
  return [
    {
      id: "app-forestland-fill", type: "fill", source: "protomaps", "source-layer": "landuse",
      filter: ["in", ["get", "kind"], ["literal", FOREST_KINDS]],
      paint: {
        "fill-color": dark ? "#3ddc63" : "#2e8b3d",
        "fill-opacity": dark ? 0.08 : 0.1,
      },
    },
    {
      id: "app-publicland-fill", type: "fill", source: "protomaps", "source-layer": "landuse",
      filter: ["in", ["get", "kind"], ["literal", PUBLIC_KINDS]],
      paint: {
        "fill-color": dark ? "#3ddc63" : "#2e8b3d",
        "fill-opacity": dark ? 0.16 : 0.18,
      },
    },
    {
      id: "app-military-fill", type: "fill", source: "protomaps", "source-layer": "landuse",
      filter: ["in", ["get", "kind"], ["literal", MILITARY_KINDS]],
      paint: {
        "fill-color": dark ? "#ff4545" : "#c03030",
        "fill-opacity": dark ? 0.22 : 0.2,
      },
    },
  ];
}

/** Boundary lines — drawn on top so the legal edge is unmistakable. */
function publicLandLines(themeName: ThemeName): any[] {
  const dark = themeName === "dark";
  return [
    {
      id: "app-publicland-line", type: "line", source: "protomaps", "source-layer": "landuse",
      filter: ["in", ["get", "kind"], ["literal", PUBLIC_KINDS]],
      paint: {
        "line-color": dark ? "#4ade4a" : "#1f7a1f",
        "line-width": ["interpolate", ["linear"], ["zoom"], 6, 0.8, 12, 1.6],
        "line-dasharray": [3, 2],
        "line-opacity": 0.8,
      },
    },
    {
      id: "app-military-line", type: "line", source: "protomaps", "source-layer": "landuse",
      filter: ["in", ["get", "kind"], ["literal", MILITARY_KINDS]],
      paint: {
        "line-color": dark ? "#ff5555" : "#b02020",
        "line-width": ["interpolate", ["linear"], ["zoom"], 6, 1.0, 12, 2.0],
        "line-dasharray": [1.5, 1.2],
        "line-opacity": 0.85,
      },
    },
  ];
}

/** Fishing overlay fills — tint still water so lakes read as a fishable
 *  surface. Inserted under roads, like the public-land fills. */
function fishingFills(): any[] {
  return [
    {
      id: "app-fish-fill", type: "fill", source: "protomaps", "source-layer": "water",
      filter: ["in", ["get", "kind"], ["literal", STILL_FISH]],
      paint: { "fill-color": "#38d6ff", "fill-opacity": 0.16 },
    },
  ];
}

/** Fishing overlay lines — a cyan outline on every fishable water body so
 *  rivers and creeks stand out and read as tappable. */
function fishingLines(): any[] {
  return [
    {
      id: "app-fish-line", type: "line", source: "protomaps", "source-layer": "water",
      filter: ["in", ["get", "kind"], ["literal", FISHABLE_KINDS]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": "#38d6ff",
        "line-width": ["interpolate", ["linear"], ["zoom"], 8, 0.8, 12, 1.8, 15, 3.2],
        "line-opacity": 0.9,
      },
    },
  ];
}

/** Drinking-water source POIs (springs/wells), shown with the Fishing overlay.
 *  Dots + labels, drawn on top like the resource POIs. */
function fishingPois(t: (typeof THEME)[ThemeName]): any[] {
  const filter: any = ["in", ["get", "kind"], ["literal", WATER_SOURCE_KINDS]];
  return [
    {
      id: "app-fish-src-dot", type: "circle", source: "protomaps", "source-layer": "pois",
      filter, minzoom: 11,
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, 3, 14, 5.5, 16, 7.5],
        "circle-color": "#3fa9f5",
        "circle-stroke-color": "#0a0a0a",
        "circle-stroke-width": 1.5,
        "circle-opacity": 0.92,
      },
    },
    {
      id: "app-fish-src-label", type: "symbol", source: "protomaps", "source-layer": "pois",
      filter: ["all", filter, ["has", "name"]], minzoom: 14,
      layout: {
        "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"],
        "text-size": 10, "text-offset": [0, 0.9], "text-anchor": "top", "text-optional": true,
      },
      paint: { "text-color": "#3fa9f5", "text-halo-color": t.halo, "text-halo-width": 1.4 },
    },
  ];
}

/** Wild-food overlay fills — green for wild ground, amber for cultivated. */
function forageFills(): any[] {
  return [
    {
      id: "app-forage-wild-fill", type: "fill", source: "protomaps", "source-layer": "landuse",
      filter: ["in", ["get", "kind"], ["literal", FORAGE_WILD]],
      paint: { "fill-color": "#5fd06a", "fill-opacity": 0.14 },
    },
    {
      id: "app-forage-crop-fill", type: "fill", source: "protomaps", "source-layer": "landuse",
      filter: ["in", ["get", "kind"], ["literal", FORAGE_CROP]],
      paint: { "fill-color": "#ffbe5a", "fill-opacity": 0.16 },
    },
  ];
}

function resourceLayers(t: (typeof THEME)[ThemeName]): any[] {
  const out: any[] = [];
  for (const cat of activeResources) {
    const c = RESOURCE_CATS[cat];
    if (!c) continue;
    const filter: any = ["in", ["get", "kind"], ["literal", c.kinds]];
    out.push({
      id: `res-${cat}-dot`, type: "circle", source: "protomaps", "source-layer": "pois",
      filter, minzoom: 11,
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, 3, 14, 5.5, 16, 7.5],
        "circle-color": c.color,
        "circle-stroke-color": "#0a0a0a",
        "circle-stroke-width": 1.5,
        "circle-opacity": 0.92,
      },
    });
    out.push({
      id: `res-${cat}-label`, type: "symbol", source: "protomaps", "source-layer": "pois",
      filter: ["all", filter, ["has", "name"]], minzoom: 14,
      layout: {
        "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"],
        "text-size": 10, "text-offset": [0, 0.9], "text-anchor": "top",
        "text-optional": true,
      },
      paint: { "text-color": c.color, "text-halo-color": t.halo, "text-halo-width": 1.4 },
    });
  }
  return out;
}

function emphasisLayers(t: (typeof THEME)[ThemeName]): any[] {
  return [
    {
      id: "app-forest-casing", type: "line", source: "protomaps", "source-layer": "roads",
      filter: ["==", ["get", "kind_detail"], "track"], minzoom: 9,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": t.forestCasing,
        "line-width": ["interpolate", ["linear"], ["zoom"], 10, 2.0, 13, 3.6, 16, 6.5],
        "line-opacity": 0.55,
      },
    },
    {
      id: "app-forest-roads", type: "line", source: "protomaps", "source-layer": "roads",
      filter: ["==", ["get", "kind_detail"], "track"], minzoom: 9,
      layout: { "line-cap": "butt", "line-join": "round" },
      paint: {
        "line-color": t.forest, "line-dasharray": [2, 1.4],
        "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.9, 13, 1.9, 16, 3.4],
      },
    },
    {
      id: "app-trail-casing", type: "line", source: "protomaps", "source-layer": "roads",
      filter: ["in", ["get", "kind_detail"], ["literal", TRAIL_KINDS]], minzoom: 10,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": t.trailCasing,
        "line-width": ["interpolate", ["linear"], ["zoom"], 11, 1.6, 14, 3.0, 16, 5.0],
        "line-opacity": 0.5,
      },
    },
    {
      id: "app-trails", type: "line", source: "protomaps", "source-layer": "roads",
      filter: ["in", ["get", "kind_detail"], ["literal", TRAIL_KINDS]], minzoom: 10,
      layout: { "line-cap": "butt", "line-join": "round" },
      paint: {
        "line-color": t.trail, "line-dasharray": [1.4, 1.3],
        "line-width": ["interpolate", ["linear"], ["zoom"], 11, 0.8, 14, 1.8, 16, 2.8],
      },
    },
    {
      id: "app-forest-labels", type: "symbol", source: "protomaps", "source-layer": "roads",
      filter: ["all", ["==", ["get", "kind_detail"], "track"], ["has", "name"]], minzoom: 13,
      layout: {
        "symbol-placement": "line", "text-field": ["get", "name"],
        "text-font": ["Noto Sans Medium"], "text-size": 11, "text-max-angle": 40,
      },
      paint: { "text-color": t.label, "text-halo-color": t.halo, "text-halo-width": 1.6 },
    },
    {
      id: "app-trail-labels", type: "symbol", source: "protomaps", "source-layer": "roads",
      filter: ["all", ["in", ["get", "kind_detail"], ["literal", TRAIL_KINDS]], ["has", "name"]], minzoom: 13,
      layout: {
        "symbol-placement": "line", "text-field": ["get", "name"],
        "text-font": ["Noto Sans Italic"], "text-size": 11, "text-max-angle": 40,
      },
      paint: { "text-color": t.trailLabel, "text-halo-color": t.halo, "text-halo-width": 1.6 },
    },
  ];
}

let currentTheme: ThemeName = "dark";
// Persisted like every sibling overlay: turning terrain off is a deliberate
// choice to save GPU and battery, and it did not survive a relaunch.
let terrainOn = localStorage.getItem("griddown_terrain") !== "0";
// Battery saver: dim the screen and drop the GPU-heavy layers (hillshade/
// contours). Off-grid, screen brightness and GPU are most of the battery.
let batteryOn = localStorage.getItem("griddown_battery") === "1";
// Terrain (hillshade/contours) only exists for regions with a local DEM.
let terrainAvailable = true;
let map: maplibregl.Map;

// The stock dark flavor draws roads in #333–#47 greys on a near-black
// background — nearly invisible in the field. Lift them to clear greys,
// brighter the more important the road. Casings/tunnels stay dark so the
// contrast still reads.
const DARK_ROAD_COLORS: [RegExp, string][] = [
  [/_highway(_late|_early)?$/, "#b0b6c2"],
  [/_major(_late|_early)?$/, "#9aa1ad"],
  [/_(minor|link)$/, "#7e8694"],
  [/_(minor_service|other|taxiway|runway|pier)$/, "#636b78"],
];

// Labels get the same treatment: the stock flavor's #3d–#7a greys drown in
// hillshade and overlay shading. Bright text + a strong dark halo.
const DARK_LABEL_COLORS: [RegExp, string][] = [
  [/^places_locality$/, "#eef1f6"], // cities & towns — the ones you navigate by
  [/^places_subplace$/, "#c3cad4"],
  [/^places_region$/, "#a8afba"],
  [/^places_country$/, "#8f96a3"],
  [/^roads_labels_major$/, "#c9cfd9"],
  [/^roads_labels_minor$/, "#a5acb8"],
  [/^(water_|earth_label)/, "#8fa8c4"],
  [/^address_label$/, "#7d8490"],
];

function brightenDarkRoads(base: any[]) {
  for (const l of base) {
    if (typeof l.id !== "string") continue;
    if (
      l.type === "line" &&
      l.id.startsWith("roads_") &&
      !l.id.includes("casing") &&
      !l.id.includes("tunnels")
    ) {
      for (const [re, color] of DARK_ROAD_COLORS) {
        if (re.test(l.id)) {
          l.paint = { ...l.paint, "line-color": color };
          break;
        }
      }
    }
    if (l.type === "symbol") {
      for (const [re, color] of DARK_LABEL_COLORS) {
        if (re.test(l.id)) {
          l.paint = {
            ...l.paint,
            "text-color": color,
            "text-halo-color": "#0b0d11",
            "text-halo-width": 1.7,
          };
          break;
        }
      }
    }
  }
}

function buildStyle(themeName: ThemeName): maplibregl.StyleSpecification {
  const t = THEME[themeName];
  const base = layers("protomaps", namedFlavor(t.flavor), { lang: "en" }) as any[];
  if (themeName === "dark") brightenDarkRoads(base);

  // An always-present, fully transparent fill over every landuse polygon, so
  // Camp check can read the land — forest, wetland, and especially military —
  // from queryRenderedFeatures no matter which overlays are on. The base style
  // only draws a few landuse kinds, so without this the "avoid military land"
  // gate and tree-cover check silently miss most ground. A zero-opacity fill is
  // invisible but still answers feature queries; visibility:none would not.
  base.push({
    id: "app-landuse-query",
    type: "fill",
    source: "protomaps",
    "source-layer": "landuse",
    paint: { "fill-color": "#000000", "fill-opacity": 0 },
  });

  // Lakes carry their name on a separate label POINT, not on the polygon you
  // tap — so tapping a lake hits an unnamed shape. This invisible layer makes
  // those name points queryable, so the Fishing identify can recover the name.
  base.push({
    id: "app-water-name",
    type: "circle",
    source: "protomaps",
    "source-layer": "water",
    filter: ["all", ["==", ["geometry-type"], "Point"], ["has", "name"]],
    paint: { "circle-radius": 3, "circle-opacity": 0, "circle-stroke-width": 0 },
  });

  // Public land has the same problem lakes do, one step worse: the `landuse`
  // polygons carry ONLY `kind` and `sort_rank` — no name field exists on them.
  // The unit names ("Three Sisters Wilderness") live in `pois` as separate
  // points. This invisible layer makes them queryable so a tapped polygon can
  // be matched to the name whose point falls inside it.
  base.push({
    id: "app-land-name",
    type: "circle",
    source: "protomaps",
    "source-layer": "pois",
    filter: [
      "all",
      ["==", ["geometry-type"], "Point"],
      ["has", "name"],
      ["in", ["get", "kind"], ["literal", [...PUBLIC_KINDS, ...MILITARY_KINDS, "forest", "wood"]]],
    ],
    paint: { "circle-radius": 3, "circle-opacity": 0, "circle-stroke-width": 0 },
  });

  const sources: any = {
    protomaps: {
      type: "vector",
      url: PMTILES_URL,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a> contributors',
    },
  };

  if (terrainOn && terrainAvailable && !batteryOn) {
    sources.dem = {
      type: "raster-dem",
      tiles: [demTiles()],
      encoding: "terrarium",
      tileSize: 256,
      maxzoom: 12,
      attribution:
        'Elevation: <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank">Terrain Tiles / USGS</a>',
    };
    sources.contours = {
      type: "vector",
      tiles: [
        demContourUrl({
          multiplier: 3.28084, // meters -> feet
          overzoom: 1,
          elevationKey: "ele",
          levelKey: "level",
          contourLayer: "contours",
          thresholds: {
            10: [500, 2500],
            12: [200, 1000],
            13: [100, 500],
            14: [40, 200],
          },
        }),
      ],
      maxzoom: 15,
    };

    const hillshade: any = {
      id: "app-hillshade", type: "hillshade", source: "dem",
      paint: {
        "hillshade-exaggeration": 0.5,
        "hillshade-shadow-color": t.hillShadow,
        "hillshade-highlight-color": t.hillHighlight,
        "hillshade-accent-color": t.hillShadow,
      },
    };
    const contourLine: any = {
      id: "app-contours", type: "line", source: "contours", "source-layer": "contours",
      minzoom: 11,
      paint: {
        "line-color": t.contour,
        "line-opacity": ["case", [">", ["get", "level"], 0], 0.55, 0.3],
        "line-width": ["case", [">", ["get", "level"], 0], 1.3, 0.6],
      },
    };

    // Insert terrain just below the road layers so it shades land, not roads.
    const firstRoad = base.findIndex(
      (l) => typeof l.id === "string" && l.id.startsWith("roads")
    );
    const at = firstRoad >= 0 ? firstRoad : base.length;
    base.splice(at, 0, hillshade, contourLine);
  }

  if (publicLandOn) {
    // Fills go under the roads (over hillshade); boundary lines go on top.
    const firstRoad = base.findIndex(
      (l) => typeof l.id === "string" && l.id.startsWith("roads")
    );
    base.splice(firstRoad >= 0 ? firstRoad : base.length, 0, ...publicLandFills(themeName));
  }

  if (fishingOn) {
    // Water tint sits under the roads too, so a road crossing a river stays on
    // top of the highlight rather than being washed out by it.
    const firstRoad = base.findIndex(
      (l) => typeof l.id === "string" && l.id.startsWith("roads")
    );
    base.splice(firstRoad >= 0 ? firstRoad : base.length, 0, ...fishingFills());
  }

  if (wildfoodOn) {
    const firstRoad = base.findIndex(
      (l) => typeof l.id === "string" && l.id.startsWith("roads")
    );
    base.splice(firstRoad >= 0 ? firstRoad : base.length, 0, ...forageFills());
  }

  const contourLabels: any[] = terrainOn && terrainAvailable && !batteryOn
    ? [
        {
          id: "app-contour-labels", type: "symbol", source: "contours", "source-layer": "contours",
          filter: [">", ["get", "level"], 0], minzoom: 12,
          layout: {
            "symbol-placement": "line", "text-field": ["concat", ["to-string", ["get", "ele"]], " ft"],
            "text-font": ["Noto Sans Regular"], "text-size": 10, "text-max-angle": 30,
            "symbol-spacing": 320,
          },
          paint: {
            "text-color": THEME[themeName].contour,
            "text-halo-color": THEME[themeName].contourHalo, "text-halo-width": 1.4,
          },
        },
      ]
    : [];

  // Layer order is legibility: our line overlays (trails, forest roads,
  // public-land boundaries) must sit ABOVE base roads but BELOW every label,
  // or they strike through town names. Only our own labels + POI dots go on top.
  const emph = emphasisLayers(t);
  const emphLines = emph.filter((l) => l.type !== "symbol");
  const emphLabels = emph.filter((l) => l.type === "symbol");
  const overlayLines = [
    ...(publicLandOn ? publicLandLines(themeName) : []),
    ...(fishingOn ? fishingLines() : []),
    ...emphLines,
  ];
  const firstSymbol = base.findIndex((l) => l.type === "symbol");
  const at = firstSymbol >= 0 ? firstSymbol : base.length;
  base.splice(at, 0, ...overlayLines);

  return {
    version: 8,
    glyphs: `${origin}/fonts/{fontstack}/{range}.pbf`,
    sprite: `${origin}/sprites/${t.sprite}`,
    sources,
    layers: [
      ...base, ...emphLabels, ...resourceLayers(t),
      ...(fishingOn ? fishingPois(t) : []),
      ...contourLabels,
    ],
  } as maplibregl.StyleSpecification;
}

document.body.style.background = THEME[currentTheme].bg;

/**
 * Confirm the bundled region's basemap is actually there and is PMTiles.
 *
 * A missing file 404s inside the pmtiles protocol, which is not an uncaught
 * error — `surfaceError` never sees it and the user just gets a blank map with
 * no explanation. That exact failure (a deleted `public/mapdata/` symlink) went
 * unnoticed for two days because an active downloaded pack meant the app never
 * loaded the region file. Check it up front and say so plainly.
 */
async function checkBasemap(file: string): Promise<string | null> {
  // Never wait forever on a check whose only job is to explain a failure.
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 5000);
  try {
    const r = await fetch(`${origin}/mapdata/${file}`, {
      headers: { Range: "bytes=0-6" },
      signal: ctl.signal,
    });
    if (!r.ok) {
      return `Basemap ${file} is missing (HTTP ${r.status}). Reinstall it or pick a downloaded pack.`;
    }
    // Read only the first bytes off the stream. NOT `r.arrayBuffer()`: a server
    // that ignores Range answers 200 with the whole archive, and buffering a
    // ~500 MB basemap to check 7 characters would hang or OOM the app at
    // startup — the opposite of what this check is for.
    const head = r.body ? await firstBytes(r.body, 7) : new Uint8Array();
    if (!new TextDecoder().decode(head).startsWith("PMTiles")) {
      return `Basemap ${file} isn't a PMTiles archive — it may be truncated.`;
    }
    return null;
  } catch (e) {
    // A timeout says the read was slow, not that the file is absent — don't
    // cry wolf about a basemap that may be perfectly fine.
    if (ctl.signal.aborted) return null;
    return `Can't read basemap ${file}: ${e instanceof Error ? e.message : String(e)}`;
  } finally {
    clearTimeout(timer);
  }
}

/** First n bytes of a stream, then cancel it — never buffers the whole body. */
async function firstBytes(body: ReadableStream<Uint8Array>, n: number): Promise<Uint8Array> {
  const reader = body.getReader();
  const out = new Uint8Array(n);
  let got = 0;
  try {
    while (got < n) {
      const { done, value } = await reader.read();
      if (done) break;
      const take = Math.min(n - got, value.length);
      out.set(value.subarray(0, take), got);
      got += take;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return out.subarray(0, got);
}

/**
 * Where to read the region's basemap from.
 *
 * The bundled starter pack cannot be fetched from the frontend the way every
 * other file in `public/` is. PMTiles reads an archive with HTTP range
 * requests, and the protocol serving the bundled frontend implements none — it
 * answers with the whole file and a 200, which the PMTiles reader refuses
 * outright rather than guessing. That is a grey screen on a fresh install of
 * any packaged build, while `tauri dev` works perfectly, because Vite serves
 * ranges. Which is exactly why it took a real device to notice.
 *
 * In the app it therefore goes through the asset protocol, which does implement
 * ranges and is how downloaded packs have always been read. In a browser there
 * is no asset protocol, and whatever is serving the page serves ranges anyway.
 */
async function regionPmtilesUrl(region: { pmtiles: string }): Promise<string> {
  const plain = `pmtiles://${origin}/mapdata/${region.pmtiles}`;
  if (typeof (window as any).__TAURI_INTERNALS__ === "undefined") return plain;
  try {
    const path = await invoke<string>("starter_path");
    return `pmtiles://${convertFileSrc(path)}`;
  } catch (err) {
    // A map that might not draw beats no map at all: the plain URL is still
    // correct anywhere ranges are served.
    console.error("[starter] falling back to the frontend copy", err);
    return plain;
  }
}

async function start() {
  const region = await loadRegion();
  PMTILES_URL = await regionPmtilesUrl(region);

  const stateEl = document.getElementById("hud-state");
  if (stateEl) stateEl.textContent = region.name;

  // Start the check but DON'T await it here: nothing about creating the map
  // depends on the answer, and awaiting would let a slow or stalled read delay
  // — or with no timeout, permanently prevent — the map ever being built.
  //
  // Skip it entirely when a downloaded pack is active: that pack replaces the
  // bundled region seconds later, so complaining about a region file nothing
  // will read is a false alarm for anyone running purely off packs.
  const basemapCheck = localStorage.getItem("griddown_active_state")
    ? Promise.resolve(null)
    : checkBasemap(region.pmtiles);

  // The saved colour choice, resolved for where the map opens ("Auto" needs a
  // place to read the sun for). Before the map exists, so the first style built
  // is already the right one.
  wantedTheme = initialTheme({ lat: region.center[1], lng: region.center[0] });
  currentTheme = nightVisOn() ? "dark" : wantedTheme;
  applyThemeUi();

  map = new maplibregl.Map({
    container: "map",
    center: region.center,
    zoom: region.zoom,
    hash: false,
    attributionControl: { compact: true },
    style: buildStyle(currentTheme),
  });

  // Immediately, before anything can draw: on iOS the map is built against a
  // container WKWebView is about to lay out again, and MapLibre discards the
  // one notification it gets about that. See mapsize.ts — the visible symptom
  // is the GPS dot sitting off the centre crosshair until you rotate the phone.
  keepMapSized(map);

  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");

  // "Where am I" — one fix, marked with a dot and an accuracy circle, the map
  // centred on it. Never a continuous GPS watch: a stray one was the single
  // heaviest battery drain available to us, and the rest of the app is one-shot
  // too (route.ts, compass.ts). The fix comes from geoloc.ts, which on a phone
  // uses the native location plugin so there is only the OS permission prompt,
  // not WKWebView's extra per-website one.

  // --- User-location dot + accuracy circle --------------------------------
  // Drawn here rather than by MapLibre's GeolocateControl: that control is
  // hardwired to the web geolocation API, which is exactly the double-prompt
  // this whole change avoids.
  let shownFix: GeoFix | null = null;
  const ULOC = "gd-userloc";

  function accuracyRing(lng: number, lat: number, metres: number, n = 64): [number, number][] {
    const R = 6378137;
    const latR = (lat * Math.PI) / 180;
    const ring: [number, number][] = [];
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * 2 * Math.PI;
      const dLat = ((metres * Math.cos(a)) / R) * (180 / Math.PI);
      const dLng = ((metres * Math.sin(a)) / (R * Math.cos(latR))) * (180 / Math.PI);
      ring.push([lng + dLng, lat + dLat]);
    }
    return ring;
  }
  function ensureUserLayers() {
    if (map.getSource(ULOC)) return;
    map.addSource(ULOC, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    const firstSymbol = map.getStyle().layers.find((l) => l.type === "symbol")?.id;
    // The accuracy circle is a Polygon; the dot is a Point — both live on one
    // source, split by geometry type. The dot is a GL circle, not a DOM marker,
    // so it renders at exactly the projected coordinate and lands on the
    // centre crosshair when the map is centred on you (no marker-transform drift).
    map.addLayer(
      { id: "gd-userloc-fill", type: "fill", source: ULOC,
        filter: ["==", ["geometry-type"], "Polygon"],
        paint: { "fill-color": "#3b82f6", "fill-opacity": 0.15 } },
      firstSymbol
    );
    map.addLayer(
      { id: "gd-userloc-ring", type: "line", source: ULOC,
        filter: ["==", ["geometry-type"], "Polygon"],
        paint: { "line-color": "#3b82f6", "line-opacity": 0.5, "line-width": 1 } },
      firstSymbol
    );
    map.addLayer(
      { id: "gd-userloc-dot", type: "circle", source: ULOC,
        filter: ["==", ["geometry-type"], "Point"],
        paint: {
          "circle-radius": 7,
          "circle-color": "#3b82f6",
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 3,
        } },
      firstSymbol
    );
  }
  function drawUserLoc(f: GeoFix) {
    ensureUserLayers();
    const feats: GeoJSON.Feature[] = [
      { type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [f.lng, f.lat] } },
    ];
    if (f.accuracy && f.accuracy > 1) {
      feats.push({
        type: "Feature",
        properties: {},
        geometry: { type: "Polygon", coordinates: [accuracyRing(f.lng, f.lat, f.accuracy)] },
      });
    }
    (map.getSource(ULOC) as maplibregl.GeoJSONSource | undefined)?.setData({
      type: "FeatureCollection",
      features: feats,
    });
  }
  // A theme switch rebuilds the style and drops the source/layers; restore them.
  map.on("style.load", () => {
    if (shownFix) drawUserLoc(shownFix);
  });

  // --- Combined locate / heading-up control -------------------------------
  //
  // One button, three states, like the location button in other map apps:
  //   off      → tap: find me and centre there (a one-shot fix + dot).
  //   located  → tap: turn the map to face the way I point, centred on me.
  //   heading  → tap: back to north up.
  //
  // Heading is compass-driven (device orientation), never a GPS watch, so it
  // stays consistent with the deliberately one-shot Locate and costs no extra
  // battery.
  type LocState = "off" | "located" | "heading";
  let locState: LocState = "off";
  let locBusy = false; // true while a fix is being fetched
  let locBtn: HTMLButtonElement | null = null;
  let lastFix: { lng: number; lat: number } | null = null;
  /** Where the camera was last put ON PURPOSE, so "has the user panned away?"
   *  is asked against the map's own history rather than the moving fix. */
  let followAnchor: { lng: number; lat: number } | null = null;
  /** Tears down the in-flight locate watch. See locateUser. */
  let locateAbort: AbortController | null = null;
  /** The live locate, so a second caller joins it instead of starting another. */
  let locateInFlight: Promise<GeoFix> | null = null;
  let headingBusy = false; // true while the iOS permission prompt is pending
  let headingDec = 0; // magnetic→true correction for the area, degrees
  let smoothBearing = 0; // continuous, low-pass filtered to damp sensor jitter

  /**
   * Record a position, wherever in the app it came from: the dot, the accuracy
   * circle and `lastFix` all move together, or none of them do.
   *
   * Every consumer of geoloc.ts goes through here. A fix taken to recompute a
   * route, or to find the nearest water, is the same fact about where you are as
   * one taken by the locate button — but only the button used to draw it. The
   * water card set `lastFix` and left the dot alone; the route recompute set
   * neither, so it built a route from where you were standing while the map went
   * on marking you at wherever the button had last put the dot. A dot that lies
   * about your position is worse than no dot: it is the thing you would point at
   * to say "I am here".
   *
   * The three moving together is also what `dotAdrift` depends on — it asks how
   * far the DOT is from the crosshair by measuring `lastFix`, which is only the
   * same question while the two cannot disagree.
   */
  function noteFix(f: GeoFix) {
    lastFix = { lng: f.lng, lat: f.lat };
    shownFix = f;
    // Drawing can throw — MapLibre refuses addSource while a non-diffed
    // setStyle is still loading — and every caller has better things to do with
    // a good fix than abandon it over the dot. Locate turned a valid fix into
    // "Couldn't get a location fix", and Get there's recompute stuck on
    // "Recomputing…". The style.load redraw puts the dot back from shownFix.
    try {
      drawUserLoc(f);
    } catch (e) {
      console.error("location dot draw failed", e);
    }
  }

  /** How far the dot may sit from the crosshair before a tap on a lit locate
   *  button means "bring me back" rather than "next mode". Pixels, not metres:
   *  200 m is off the screen at z16 and inside the dot at z10, and this is a
   *  question about what you can see. */
  const ADRIFT_PX = 40;
  /** Is the dot visibly away from the crosshair? False with no fix — there is
   *  nothing to come back to. */
  function dotAdrift(): boolean {
    if (!lastFix) return false;
    const p = map.project([lastFix.lng, lastFix.lat]);
    const b = map.getCanvas().getBoundingClientRect();
    return Math.hypot(p.x - b.width / 2, p.y - b.height / 2) > ADRIFT_PX;
  }
  /** Put the crosshair back on the dot, and resume following refinements. */
  function recentreOnFix() {
    if (!lastFix) return;
    map.easeTo({ center: [lastFix.lng, lastFix.lat], duration: 400 });
    followAnchor = { lng: lastFix.lng, lat: lastFix.lat };
  }

  const LOCATE_SVG =
    '<svg class="gd-loc-svg" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">' +
    '<circle cx="12" cy="12" r="4.4" fill="none" stroke="currentColor" stroke-width="2"/>' +
    '<circle cx="12" cy="12" r="1.5" fill="currentColor"/>' +
    '<path d="M12 1.5V5M12 19v3.5M1.5 12H5M19 12h3.5" stroke="currentColor" stroke-width="2"/></svg>';
  const HEADING_SVG =
    '<svg class="gd-loc-svg" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">' +
    '<path d="M12 2 L19 21 L12 16.5 L5 21 Z" fill="currentColor"/></svg>';

  function renderLoc() {
    if (!locBtn) return;
    const heading = locState === "heading";
    locBtn.innerHTML = heading ? HEADING_SVG : LOCATE_SVG;
    locBtn.classList.toggle("gd-on", locState !== "off");
    locBtn.classList.toggle("gd-busy", locBusy);
    locBtn.setAttribute("aria-pressed", String(locState !== "off"));
    locBtn.title = locBusy
      ? "Finding your location…"
      : heading
        ? "Heading up — tap for north up"
        : locState === "located"
          ? "Located — tap to turn the map to face your heading"
          : "Show my location";
  }

  function applyHeading(e: DeviceOrientationEvent) {
    const mag = headingFrom(e);
    if (mag == null) return;
    const target = magneticToTrue(mag, headingDec);
    // Ease a quarter of the way toward the reading each event, along the short
    // arc — smooths the noisy sensor and crosses north without spinning. The
    // map is true-north, so the magnetic reading is corrected first.
    smoothBearing += shortestTurn(smoothBearing, target) * 0.25;
    map.setBearing(((smoothBearing % 360) + 360) % 360);
  }
  function stopHeadingSensor() {
    window.removeEventListener("deviceorientationabsolute" as any, applyHeading);
    window.removeEventListener("deviceorientation", applyHeading);
  }

  /** Begin heading-up: centre on the user (not the crosshair) and rotate. */
  async function startHeading(): Promise<boolean> {
    const doe = (window as any).DeviceOrientationEvent;
    if (!doe) {
      toast("No compass on this device — heading-up needs a phone or tablet.", "error");
      return false;
    }
    // iOS gates the sensor behind a permission prompt that must come from a user
    // gesture — the click that called this is that gesture. `headingBusy` blocks
    // a second tap from starting a second prompt while it's pending.
    if (typeof doe.requestPermission === "function") {
      if (headingBusy) return false;
      headingBusy = true;
      try {
        if ((await doe.requestPermission()) !== "granted") {
          toast("Compass permission denied — can't turn the map to your heading.", "error");
          return false;
        }
      } catch {
        toast("Couldn't start the compass.", "error");
        return false;
      } finally {
        headingBusy = false;
      }
    }
    // Centre on you rather than wherever the map was left. lastFix is from the
    // locate that got us to this state, so it's fresh — no extra GPS.
    const at = lastFix ?? { lng: map.getCenter().lng, lat: map.getCenter().lat };
    if (lastFix) map.easeTo({ center: [lastFix.lng, lastFix.lat], duration: 400 });
    // The same refusal compass.ts makes: past its validity the model drifts,
    // and a stale correction looks exactly like a good one. Heading up then
    // turns the map to magnetic north, uncorrected, rather than to a guess.
    try {
      headingDec = modelValidFor() ? declination(at.lat, at.lng) : 0;
    } catch {
      headingDec = 0;
    }
    smoothBearing = map.getBearing();
    window.addEventListener("deviceorientationabsolute" as any, applyHeading);
    window.addEventListener("deviceorientation", applyHeading);
    toast("Heading up — the map turns to face the way you point. Tap again for north up.", "info");
    return true;
  }

  /** Fetch a fix, centre on it, and mark it. Throws on failure. Shared by the
   *  locate button and the compass panel ("go to my location first"). */
  async function locateUser(): Promise<GeoFix> {
    // One locate at a time, SHARED rather than restarted. The watch outlives
    // the promise by up to REFINE_MS, so a second caller arriving inside that
    // window used to stack another high-accuracy watch — N concurrent watches,
    // the battery cost this path exists to avoid.
    //
    // Sharing beats cancelling the old one: the locate button and the compass
    // panel both ask for a fix, and cancelling made whichever asked first
    // report "couldn't get a location fix" to a user who was at that moment
    // being located perfectly well by the request that replaced it.
    if (locateInFlight) return locateInFlight;
    const ctl = new AbortController();
    locateAbort = ctl;
    const run = locateOnce(ctl);
    locateInFlight = run;
    try {
      return await run;
    } finally {
      if (locateInFlight === run) locateInFlight = null;
    }
  }

  async function locateOnce(ctl: AbortController): Promise<GeoFix> {
    /** The sharpest fix the camera has not caught up with yet. */
    let waiting: GeoFix | null = null;
    let hooked = false; // a moveend listener is already installed

    /**
     * Keep the dot ON the crosshair. The crosshair is the map's centre and
     * everything else reads the ground under it — the coordinate collar,
     * elevation, camp check — so a dot beside it means those readouts describe
     * somewhere you are not.
     *
     * Measured against `followAnchor`, which only moves when WE move the
     * camera. Testing against shownFix instead was self-defeating: one skipped
     * ease left the anchor at the sharpened fix while the map sat on the coarse
     * one, and every later comparison then failed too — the map stayed parked
     * while the dot walked away.
     *
     * Only ever asked of a camera that has ARRIVED — see the deferral below.
     */
    const follow = () => {
      const use = waiting;
      waiting = null;
      if (!use || ctl.signal.aborted || locState === "off") return;
      const c = map.getCenter();
      const following =
        !!followAnchor && haversine([c.lng, c.lat], [followAnchor.lng, followAnchor.lat]) < 200;
      if (!following) return;
      map.easeTo({ center: [use.lng, use.lat], duration: 400 });
      followAnchor = { lng: use.lng, lat: use.lat };
    };

    // Show the first position the phone can give, then sharpen it in place.
    // Waiting for a full-accuracy GPS fix before drawing anything left the
    // button spinning for up to fifteen seconds on iOS.
    const f = await getFixFast((better, _final) => {
      // Stale callbacks must not steer the map: this watch can still be
      // refining after the user has turned locate off or started a new one.
      if (ctl.signal.aborted || locState === "off") return;
      noteFix(better);
      waiting = better; // getFixFast only ever hands back a sharper fix

      // The WHOLE decision waits on the camera, not just the ease that follows
      // it. `getCenter()` mid-animation is wherever the flight has got to, not
      // where it is going, so a sharpened fix landing during the locate flyTo —
      // the ordinary case, since the first fix is CoreLocation's coarse cache
      // and the flight in from a whole-state view runs for seconds — was
      // compared against a camera still in transit, read as "the user has
      // panned away", and dropped. The dot had already been redrawn at the
      // sharper fix by then, so it walked off the crosshair and stayed there:
      // the mismatch this block exists to prevent, arrived at from the other
      // side. Reproduced at 46px of drift with the refinement landing 900ms
      // into the flight.
      if (!map.isMoving()) {
        follow();
        return;
      }
      // One listener, latest fix wins. Several refinements can land inside a
      // single flight, and a `once` apiece would queue that many eases against
      // the same moveend, each to a position the next one supersedes.
      if (hooked) return;
      hooked = true;
      map.once("moveend", () => {
        hooked = false;
        follow();
      });
    }, ctl.signal);
    noteFix(f);
    map.flyTo({ center: [f.lng, f.lat], zoom: Math.max(map.getZoom(), 14) });
    followAnchor = { lng: f.lng, lat: f.lat };
    return f;
  }

  async function cycleLocate() {
    if (locBusy) return;
    if (locState === "off") {
      locBusy = true;
      renderLoc();
      try {
        await locateUser();
        locState = "located";
      } catch (err) {
        // Superseded by a newer locate (the compass panel asks for one too) —
        // that request is still running and will report for itself.
        if ((err as { cancelled?: boolean })?.cancelled) return;
        const msg = err instanceof Error ? err.message : String(err);
        toast(
          /denied/i.test(msg)
            ? "Location permission denied — allow it in your system settings."
            : "Couldn't get a location fix. Most desktops have no GPS; this works on a phone or tablet.",
          "error",
          6000
        );
      } finally {
        locBusy = false;
        renderLoc();
      }
    } else if (locState === "located") {
      // A tap landing while the iOS compass prompt is still up is not an
      // answer about whether this device HAS a compass — it is the same tap
      // arriving twice. Falling through to the north-up reset on it yanked the
      // map round and reported the button off, moments before the prompt
      // resolved and set it to heading.
      if (headingBusy) return;
      // Drifted off the crosshair since the locate? Then this tap is asking to
      // be brought back, not to change mode — which is what a lit location
      // button does in every other map app, and what "the crosshair doesn't go
      // to my location when I press the location button" describes when it is
      // reported. Without it the only route back was through heading-up, and on
      // a phone whose compass permission has been denied startHeading fails,
      // turns locate off, and leaves the map exactly where it was: the button
      // lit, then dark, and the map never moving either time.
      if (dotAdrift()) {
        recentreOnFix();
        return;
      }
      // No compass (desktop, or a denied iOS prompt that will never be asked
      // again) must not trap the button here: without this the third tap has
      // nowhere to go and every further tap replays the same error.
      if (await startHeading()) {
        locState = "heading";
      } else {
        stopHeadingSensor();
        locateAbort?.abort(); // stop refining — we are leaving locate entirely
        map.easeTo({ bearing: 0, duration: 400 }); // north up
        locState = "off";
      }
      renderLoc();
    } else {
      stopHeadingSensor();
      locateAbort?.abort(); // release the GPS: locate is off from here
      map.easeTo({ bearing: 0, duration: 400 }); // north up
      locState = "off";
      renderLoc();
    }
  }

  class LocateControl implements maplibregl.IControl {
    private _c!: HTMLElement;
    onAdd() {
      const c = document.createElement("div");
      c.className = "maplibregl-ctrl maplibregl-ctrl-group";
      const b = document.createElement("button");
      b.type = "button";
      b.addEventListener("click", () => void cycleLocate());
      locBtn = b;
      c.appendChild(b);
      this._c = c;
      renderLoc();
      return c;
    }
    onRemove() {
      this._c.remove();
    }
  }
  map.addControl(new LocateControl(), "top-right");
  // Two bars, the way a topo sheet prints them — and imperial ON TOP, because
  // that is the unit everything else in this app leads with: the collar's
  // elevation, every route distance, the camp and viewshed readouts.
  //
  // Metric is added FIRST on purpose. MapLibre inserts controls in a bottom
  // corner at the front of the container rather than appending, so the last one
  // added is the one that renders above. Added in reading order, imperial ended
  // up underneath the metric bar.
  map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");
  map.addControl(new maplibregl.ScaleControl({ unit: "imperial" }), "bottom-left");

  map.on("error", (e) => {
    console.error("[map error]", e && (e as any).error ? (e as any).error : e);
  });

  // Whether a downloaded pack is already chosen. Checked here rather than
  // inferred from the basemap loading: the bundled starter pack always loads,
  // so a load failure no longer means "fresh install" the way it used to.
  const hasActivePack = !!localStorage.getItem("griddown_active_state");

  void basemapCheck.then((problem) => {
    // Report a broken basemap before anything else. A released build ships no
    // region.json, so `configured` is always false there — checking the notice
    // first would swallow every real failure behind a cheerful hint and leave a
    // grey map with nothing explaining it.
    if (problem) {
      surfaceError(problem);
      toast(problem, "error");
      return;
    }
    if (!region.configured && !hasActivePack) {
      // Running on the bundled starter pack — a real map, but the whole country
      // at low zoom. Say what it is and point at the fix, rather than letting
      // someone zoom in and conclude the app is broken when the detail runs out.
      //
      // This can be premature: a packaged build runs on a different origin than
      // dev, so it starts with empty localStorage and no active-state key, even
      // when packs are already installed. states.ts finds and activates one a
      // moment later — so the notice has to clear itself when that happens,
      // rather than sitting there over a fully detailed map.
      noMapNotice = true;
      setStickyStatus("Overview only — open Map packs");
      setNoPack(true);
      return;
    }
    if (!problem) return;
    surfaceError(problem);
    toast(problem, "error");
  });

  document.getElementById("terrain-toggle")?.addEventListener("click", () => {
    terrainOn = !terrainOn;
    localStorage.setItem("griddown_terrain", terrainOn ? "1" : "0");
    map.setStyle(buildStyle(currentTheme));
    applyThemeUi();
  });
  document.getElementById("publicland-toggle")?.addEventListener("click", () => {
    publicLandOn = !publicLandOn;
    if (!publicLandOn) document.getElementById("land-box")?.classList.add("hidden");
    localStorage.setItem("griddown_publicland", publicLandOn ? "1" : "0");
    map.setStyle(buildStyle(currentTheme));
    applyThemeUi();
  });
  document.getElementById("battery-toggle")?.addEventListener("click", () => {
    batteryOn = !batteryOn;
    localStorage.setItem("griddown_battery", batteryOn ? "1" : "0");
    map.setStyle(buildStyle(currentTheme));
    applyThemeUi();
  });
  document.getElementById("fishing-toggle")?.addEventListener("click", () => {
    fishingOn = !fishingOn;
    localStorage.setItem("griddown_fishing", fishingOn ? "1" : "0");
    map.setStyle(buildStyle(currentTheme));
    applyThemeUi();
    // The identify panel belongs to the overlay — close it when the layer goes.
    if (!fishingOn) document.getElementById("fish-box")?.classList.add("hidden");
  });
  document.getElementById("wildfood-toggle")?.addEventListener("click", () => {
    wildfoodOn = !wildfoodOn;
    localStorage.setItem("griddown_wildfood", wildfoodOn ? "1" : "0");
    map.setStyle(buildStyle(currentTheme));
    applyThemeUi();
    if (!wildfoodOn) document.getElementById("forage-box")?.classList.add("hidden");
  });
  applyThemeUi();

  // Assigned further down, once the overlay is initialised — switchToSource is
  // declared before it but only ever runs after.
  let mvumCtl: { packChanged(): void } | null = null;
  let routeCtl: {
    routeTo(lng: number, lat: number, label: string): void;
    clear(): void;
    hasRoute(): boolean;
  } | null = null;

  // --- Map info cards: tap water (Fishing) or land (Wild food) to identify it
  // and its likely food, plus the Camp-check and In-season tools. Everything
  // reads the pack's own data, so it all works offline. ---
  const fishBox = document.getElementById("fish-box");
  const forageBox = document.getElementById("forage-box");
  const landBox = document.getElementById("land-box");
  const campBox = document.getElementById("camp-box");
  const seasonBox = document.getElementById("season-box");
  const lakesBox = document.getElementById("lakes-box");
  // One generation counter across the tap-cards. ANY change to what should be on
  // screen — a new tap, a close, an overlay toggled off, another card opened —
  // bumps it, so a render still waiting on its elevation lookup sees `gen !==
  // cardGen` and no-ops instead of painting a card the user has moved on from.
  let cardGen = 0;
  const closeFishBox = () => { cardGen++; fishBox?.classList.add("hidden"); };
  // These cards all sit top-centre, so only one shows at a time — opening one
  // closes the others rather than stacking them. Bumping the token here also
  // cancels any pending render for a card we're hiding.
  function hideCards(keep?: Element | null) {
    cardGen++;
    for (const b of [fishBox, forageBox, landBox, campBox, seasonBox, lakesBox]) {
      if (b && b !== keep) b.classList.add("hidden");
    }
  }

  // ---- Fishing card ----
  function renderFishBox(
    lng: number, lat: number, kind: string, title: string, elevFt: number | null
  ) {
    // fishingOn can flip off during the elevation await — don't paint a card
    // for an overlay the user just turned off.
    if (!fishBox || !fishingOn) return;
    hideCards(fishBox);
    const g = likelyFish({ kind, name: title, elevationFt: elevFt, lat, lng });
    const regimeWord =
      g.regime === "cold" ? "coldwater" : g.regime === "warm" ? "warmwater" : "coolwater";
    const elevLabel = elevFt != null ? `${Math.round(elevFt).toLocaleString()} ft` : "elevation n/a";
    const chips = g.species.map((s) => `<span class="fish-sp">${esc(s)}</span>`).join("");
    fishBox.innerHTML = `
      <div id="fish-head">
        <span class="goto-title">&#127907; ${esc(title)}</span>
        <button id="fish-close" type="button" aria-label="Close">&times;</button>
      </div>
      <div class="fish-sub">${esc(g.waterType)} &middot; ${elevLabel} &middot; ${regimeWord}</div>
      <div class="fish-label">Likely here</div>
      <div class="fish-species">${chips}</div>
      ${elevFt == null && !terrainAvailable
        ? `<div class="fish-note">Add terrain to this pack for a sharper guess.</div>`
        : ""}
      <div class="fish-method">${esc(g.method)}</div>
      <div class="fish-drink">Before you drink it: purify first &mdash; boil 1 min, filter, or treat.
        <button id="fish-water" type="button" class="fish-link">Water how-to &rarr;</button></div>
      <div class="fish-caveat">${esc(g.caveat)}</div>
      <div class="fish-actions">
        <button id="fish-route" type="button">&#10148; Get there</button>
        <button id="fish-book" type="button">&#128214; Catch &amp; cook</button>
      </div>`;
    fishBox.classList.remove("hidden");
    document.getElementById("fish-close")?.addEventListener("click", closeFishBox);
    document.getElementById("fish-route")?.addEventListener("click", () => {
      closeFishBox();
      routeCtl?.routeTo(lng, lat, title);
    });
    document.getElementById("fish-book")?.addEventListener("click", () =>
      openHandbook("food procurement")
    );
    document.getElementById("fish-water")?.addEventListener("click", () =>
      openHandbook("water procurement")
    );
  }

  async function showFishBox(lng: number, lat: number, kind: string, name: string) {
    if (!fishBox) return;
    const gen = ++cardGen;
    // When zoomed out, the lake's on-map label isn't rendered, so the tap
    // couldn't read a name from it. Fall back to reading the name straight from
    // the tiles — but only for still water (rivers already named on the line).
    const needName = !name && STILL_FISH.includes(kind);
    const [elevM, found] = await Promise.all([
      terrainAvailable ? sampleElevationM(lng, lat) : Promise.resolve(null),
      needName ? lakeNameNear({ url: packUrl(), lng, lat }).catch(() => "") : Promise.resolve(name),
    ]);
    if (gen !== cardGen) return;
    const title = found || `Unnamed ${
      kind === "river" ? "river" : kind === "stream" ? "creek"
      : kind === "reservoir" ? "reservoir" : "water"}`;
    renderFishBox(lng, lat, kind, title, elevM == null ? null : elevM * 3.28084);
  }

  // ---- Wild-food card ----
  function renderForageBox(lng: number, lat: number, landuseKind: string, elevFt: number | null) {
    if (!forageBox || !wildfoodOn) return;
    hideCards(forageBox);
    const g = likelyForage({ landuseKind, elevationFt: elevFt, lat, lng, month: new Date().getMonth() });
    const elevLabel = elevFt != null ? `${Math.round(elevFt).toLocaleString()} ft · ` : "";
    const plants = g.plants
      .map((s) => {
        const sym = findPlant(s);
        // A hazard marker on the chip itself, so the warning is attached to the
        // name rather than sitting somewhere below it. See forage.ts: this card
        // emits names that have deadly lookalikes and no plant entry, and an
        // unmarked chip reading "Chanterelles" is the exact failure the plant
        // dataset's pairing rule exists to prevent.
        const hz = plantHazard(s);
        const mark = hz ? ' <span class="card-chip-warn">&#9888;&#65038;</span>' : "";
        const title = hz ? ` title="${esc(hz)}"` : "";
        return sym
          ? `<button class="card-chip card-chip--link" type="button" data-plant="${esc(sym)}"${title}>${esc(s)}${mark} &#8250;</button>`
          : `<span class="card-chip"${title}>${esc(s)}${mark}</span>`;
      })
      .join("");
    const hazards = g.plants
      .map((s) => [s, plantHazard(s)] as const)
      .filter(([, hz]) => hz)
      .map(([s, hz]) => `<div class="card-hazard"><b>${esc(s)}</b> — ${esc(hz)}</div>`)
      .join("");
    const game = g.game.map((s) => `<span class="card-chip">${esc(s)}</span>`).join("");
    forageBox.innerHTML = `
      <div class="card-head">
        <span class="card-title">&#127807; ${esc(g.habitat)}</span>
        <button class="card-close" type="button" aria-label="Close">&times;</button>
      </div>
      <div class="card-sub">${elevLabel}${esc(g.seasonNote)}</div>
      <div class="card-label">Wild plants</div>
      <div class="card-chips">${plants}</div>
      ${hazards ? `<div class="card-label">Before you eat any of these</div>${hazards}` : ""}
      <div class="card-label">Game</div>
      <div class="card-chips">${game}</div>
      <div class="card-hazard">Seasons, licences and bag limits still apply to every animal on that list, and they are enforced. Check before you take anything.</div>
      <div class="card-caveat">${esc(g.caution)}</div>
      <div class="card-actions">
        <button id="forage-route" type="button">&#10148; Get there</button>
        <button id="forage-book" type="button">&#128214; Plants guide</button>
      </div>`;
    forageBox.classList.remove("hidden");
    forageBox.querySelector(".card-close")?.addEventListener("click", () => {
      cardGen++;
      forageBox.classList.add("hidden");
    });
    document.getElementById("forage-route")?.addEventListener("click", () => {
      forageBox.classList.add("hidden");
      routeCtl?.routeTo(lng, lat, g.habitat);
    });
    forageBox.querySelectorAll<HTMLElement>("[data-plant]").forEach((el) => {
      el.addEventListener("click", () => {
        const sym = el.dataset.plant;
        if (sym) openPlant(sym);
      });
    });
    // The plant panel, NOT the field manual's chapter 9. That chapter contains
    // the Universal Edibility Test — touch it, taste it, chew it, swallow it,
    // wait eight hours — and the app's own doctrine (plants.ts) is the exact
    // opposite: never eat anything you have not identified with certainty. The
    // test does not work on the very things in this dataset. Amatoxins take
    // 6–24 hours to show, so the eight-hour wait clears a lethal dose of
    // Amanita; water hemlock seizes at a taste; foxglove, yew and hemlock
    // parsley kill below the dose at which anything tastes wrong. The chapter
    // stays in the manual, because it is a public-domain document and editing
    // it would be dishonest — but the foraging card must not route to it.
    document.getElementById("forage-book")?.addEventListener("click", () => openPlants());
  }

  /**
   * Who owns this ground, and what that lets you do.
   *
   * The access verdict drives the card's accent, because "may I be here" is the
   * question — a military boundary has to read as a stop, not as another
   * information card the same colour as the rest.
   */
  function renderLandBox(lng: number, lat: number, info: LandInfo) {
    if (!landBox) return;
    hideCards(landBox);
    const rules = info.rules
      .map(
        (r) =>
          `<div class="land-rule ${r.ok === true ? "yes" : r.ok === false ? "no" : ""}">` +
          `<span class="lr-k">${esc(r.label)}</span><span class="lr-v">${esc(r.value)}</span></div>`
      )
      .join("");
    const notes = info.notes.map((n) => `<li>${esc(n)}</li>`).join("");
    // Three things, in the order you want them: which unit you are in, what
    // kind of public land that is, and who runs it. The name is the headline
    // when we recovered one; the category always shows, because "what is this"
    // is the question being asked.
    const heading = info.name || info.title;
    const kindLine = info.name ? info.title : "";
    landBox.className = `card-box access-${info.access}`;
    landBox.innerHTML = `
      <div class="card-head">
        <span class="card-title">&#9634; ${esc(heading)}</span>
        <button class="card-close" type="button" aria-label="Close">&times;</button>
      </div>
      ${kindLine ? `<div class="land-kind">${esc(kindLine)}</div>` : ""}
      <div class="land-manager">${esc(info.manager)}</div>
      <div class="card-sub">${esc(info.accessNote)}</div>
      <div class="land-rules">${rules}</div>
      <div class="card-label">Worth knowing</div>
      <ul class="card-reasons">${notes}</ul>
      <div class="card-caveat">${esc(info.caveat)}</div>
      <div class="card-actions">
        <button id="land-route" type="button">&#10148; Get there</button>
      </div>`;
    landBox.classList.remove("hidden");
    landBox.querySelector(".card-close")?.addEventListener("click", () => {
      cardGen++;
      landBox.classList.add("hidden");
    });
    document.getElementById("land-route")?.addEventListener("click", () => {
      landBox.classList.add("hidden");
      routeCtl?.routeTo(lng, lat, heading);
    });
  }

  async function showForageBox(lng: number, lat: number, landuseKind: string) {
    if (!forageBox) return;
    const gen = ++cardGen;
    const elevM = terrainAvailable ? await sampleElevationM(lng, lat) : null;
    if (gen !== cardGen) return;
    renderForageBox(lng, lat, landuseKind, elevM == null ? null : elevM * 3.28084);
  }

  // Standard ray-cast point-in-ring.
  function inRing(pt: [number, number], ring: number[][]): boolean {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if ((yi > pt[1]) !== (yj > pt[1]) &&
          pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  function inGeom(pt: [number, number], geom: any): boolean {
    const inPoly = (rings: number[][][]) =>
      rings.length > 0 && inRing(pt, rings[0]) && !rings.slice(1).some((h) => inRing(pt, h));
    if (geom?.type === "Polygon") return inPoly(geom.coordinates);
    if (geom?.type === "MultiPolygon") return geom.coordinates.some(inPoly);
    return false;
  }

  // The name of a tapped lake — recovered from the separate label POINT, since
  // the polygon itself is unnamed. Returns ONLY a label that lies inside the
  // tapped polygon (unambiguous), over a bounded query; if none is rendered
  // (zoomed out, or clipped across tiles) it returns "" and the caller falls
  // back to the tile-scan lookup. Guessing the nearest on-screen label could
  // name a neighbouring lake, so it no longer does.
  function waterName(tapPt: { x: number; y: number }, polyGeom: any): string {
    if (!polyGeom) return "";
    const R = 500;
    let labels: maplibregl.MapGeoJSONFeature[] = [];
    try {
      labels = map.queryRenderedFeatures(
        [[tapPt.x - R, tapPt.y - R], [tapPt.x + R, tapPt.y + R]],
        { layers: ["app-water-name"] }
      );
    } catch { return ""; }
    for (const lf of labels) {
      const nm = lf.properties?.name;
      if (!nm || lf.geometry.type !== "Point") continue;
      if (inGeom(lf.geometry.coordinates as [number, number], polyGeom)) return String(nm);
    }
    return "";
  }

  /**
   * Land ownership under a tap, read from the always-present invisible landuse
   * fill so it works whichever overlays are drawn.
   *
   * Returns the most restrictive thing found rather than the topmost: a park
   * polygon can overlap a military boundary, and being told about the park while
   * standing on a range is the wrong answer.
   */
  /**
   * The name of a tapped public-land polygon, recovered from the `pois` label
   * point that falls inside it — the landuse polygon itself has no name field.
   *
   * Queried over the whole viewport rather than a fixed radius: a wilderness or
   * national forest can be far larger than the screen, so its label may be
   * nowhere near the tap. Containment is what makes the match unambiguous, so a
   * wide query costs nothing in correctness. A label whose kind matches the
   * polygon's wins over one that merely happens to sit inside it.
   */
  function landName(
    labels: maplibregl.MapGeoJSONFeature[],
    polyGeom: any,
    polyKind: string
  ): string {
    if (!polyGeom) return "";
    let fallback = "";
    for (const lf of labels) {
      const nm = lf.properties?.name;
      if (!nm || lf.geometry.type !== "Point") continue;
      if (!inGeom(lf.geometry.coordinates as [number, number], polyGeom)) continue;
      if (String(lf.properties?.kind || "") === polyKind) return String(nm);
      if (!fallback) fallback = String(nm);
    }
    return fallback;
  }

  function landAt(box: [maplibregl.PointLike, maplibregl.PointLike]): LandInfo | null {
    let feats: maplibregl.MapGeoJSONFeature[] = [];
    try { feats = map.queryRenderedFeatures(box, { layers: ["app-landuse-query"] }); }
    catch { return null; } // layers mid-rebuild
    if (!feats.length) return null;
    // One viewport query for the labels, shared by every candidate polygon.
    let labels: maplibregl.MapGeoJSONFeature[] = [];
    try { labels = map.queryRenderedFeatures({ layers: ["app-land-name"] }); }
    catch { /* layers mid-rebuild — fall back to unnamed */ }
    let best: LandInfo | null = null;
    for (const f of feats) {
      const kind = String(f.properties?.kind || "");
      const info = landInfo(kind, landName(labels, f.geometry, kind));
      if (!info) continue;
      if (info.access === "closed") return info; // nothing outranks keep-out
      // A named unit beats an anonymous polygon, and a polygon whose name gave
      // us a real designation beats one that only gave us a name.
      if (!best) { best = info; continue; }
      if (!best.designation && info.designation) best = info;
      else if (!best.name && info.name) best = info;
    }
    return best;
  }

  // ---- Combined tap handler: water (Fishing), then land (Wild food), then
  //      who owns the ground (Public land). Military short-circuits the lot. ----
  map.on("click", (e) => {
    if (!fishingOn && !wildfoodOn && !publicLandOn) return;
    // Don't steal the tap from the measure tool while it's placing points.
    if (!document.getElementById("measure-readout")?.classList.contains("hidden")) return;
    // Clear panels HERE, on the tap, not inside hideCards. A card render awaits
    // elevation and lake lookups first, and closing panels after that await
    // slammed shut whatever the user had opened in the meantime.
    closeAllPanels();
    const pad = 6;
    const box: [maplibregl.PointLike, maplibregl.PointLike] = [
      [e.point.x - pad, e.point.y - pad], [e.point.x + pad, e.point.y + pad],
    ];

    // Resolved once. Keep-out ground is reported before anything else, whatever
    // you tapped it for — being told what berries grow on an impact area is not
    // useful — and the same lookup answers the public-land case at the end.
    const land = publicLandOn ? landAt(box) : null;
    if (land?.access === "closed") {
      renderLandBox(e.lngLat.lng, e.lngLat.lat, land);
      return;
    }

    if (fishingOn) {
      let water: maplibregl.MapGeoJSONFeature[] = [];
      try { water = map.queryRenderedFeatures(box, { layers: ["app-fish-fill", "app-fish-line"] }); }
      catch { /* layers mid-rebuild */ }
      if (water.length) {
        const f = water.find((ff) => ff.properties && ff.properties.name) || water[0];
        const kind = String(f.properties?.kind || "water");
        let name = f.properties?.name ? String(f.properties.name) : "";
        // Rivers/streams carry their name on the line we just hit; lakes don't
        // — their name is a separate label point. Recover it from the label
        // that lies inside the lake polygon we tapped.
        if (!name) {
          const poly = water.find(
            (ff) => ff.geometry?.type === "Polygon" || ff.geometry?.type === "MultiPolygon"
          );
          name = waterName(e.point, poly?.geometry);
        }
        void showFishBox(e.lngLat.lng, e.lngLat.lat, kind, name);
        return; // a tapped lake is a lake, not the woods behind it
      }
    }
    if (wildfoodOn) {
      let ground: maplibregl.MapGeoJSONFeature[] = [];
      try { ground = map.queryRenderedFeatures(box, { layers: ["app-forage-wild-fill", "app-forage-crop-fill"] }); }
      catch { /* layers mid-rebuild */ }
      if (ground.length) {
        void showForageBox(e.lngLat.lng, e.lngLat.lat, String(ground[0].properties?.kind || "forest"));
        return;
      }
    }
    if (land) renderLandBox(e.lngLat.lng, e.lngLat.lat, land);
  });

  // ---- Camp check: score the ground under the crosshair ----
  async function groundSlopeDeg(lng: number, lat: number): Promise<number | null> {
    if (!terrainAvailable) return null;
    const d = 0.0005; // ~55 m each way
    const dLng = d / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
    const els = await Promise.all([
      sampleElevationM(lng, lat + d), sampleElevationM(lng, lat - d),
      sampleElevationM(lng + dLng, lat), sampleElevationM(lng - dLng, lat),
    ]);
    if (els.some((x) => x == null)) return null;
    const [n, s, east, west] = els as number[];
    const distY = 2 * d * 111320;
    const distX = 2 * dLng * 111320 * Math.cos((lat * Math.PI) / 180);
    const grad = Math.hypot((n - s) / distY, (east - west) / distX);
    return (Math.atan(grad) * 180) / Math.PI;
  }
  const closeCampBox = () => { cardGen++; campBox?.classList.add("hidden"); };
  async function runCampCheck() {
    if (!campBox) return;
    // Claim the slot up front; the slope lookup awaits, and a tap or another
    // tool opened meanwhile must win over this result landing late.
    const gen = ++cardGen;
    const c = map.getCenter();
    const centerPt = map.project(c);
    // Read land use from the always-on transparent query layer, so this works
    // regardless of which overlays are drawn.
    let atCenter: maplibregl.MapGeoJSONFeature[] = [];
    try { atCenter = map.queryRenderedFeatures(centerPt, { layers: ["app-landuse-query"] }); }
    catch { /* layer mid-rebuild */ }
    let land: CampInputs["land"] = "unknown";
    let tree = false, wet = false;
    for (const f of atCenter) {
      const k = String(f.properties?.kind || "");
      if (MILITARY_KINDS.includes(k)) land = "military";
      else if (land !== "military" && PUBLIC_KINDS.includes(k)) land = "public";
      if (FOREST_KINDS.includes(k)) tree = true;
      if (k === "wetland") wet = true;
    }
    let waterMeters: number | null = null;
    let searchedMeters: number | undefined;
    try {
      // Size the query box to ~3 km of ground (not a fixed pixel count), so the
      // metric thresholds in scoreCamp mean the same thing at every zoom.
      // Clamp: at least a small box, at most the viewport.
      const off = map.project([c.lng, c.lat + 3000 / 111320]);
      const cv = map.getCanvas();
      // Clamp to the viewport in CSS pixels (clientWidth/Height), matching the
      // units map.project returns — the raw canvas .width/.height are DPR-scaled.
      const pad = Math.min(
        Math.max(Math.abs(off.y - centerPt.y), 60),
        Math.max(cv.clientWidth, cv.clientHeight)
      );
      const near = map.queryRenderedFeatures(
        [[centerPt.x - pad, centerPt.y - pad], [centerPt.x + pad, centerPt.y + pad]]
      );
      // What was really searched in every direction: the box, cut down to the
      // part of it that is on screen (nothing off screen is rendered, so nothing
      // there can be queried), as ground metres. Zoomed in on a phone that is a
      // few hundred metres, and the verdict has to say so rather than claim 2 mi.
      const pxPer3km = Math.abs(off.y - centerPt.y);
      const reachPx = Math.min(
        pad,
        centerPt.x,
        centerPt.y,
        cv.clientWidth - centerPt.x,
        cv.clientHeight - centerPt.y
      );
      if (pxPer3km > 0) searchedMeters = (reachPx / pxPer3km) * 3000;
      let min = Infinity;
      for (const f of near) {
        if ((f as any).sourceLayer !== "water") continue;
        if (!FISHABLE_KINDS.includes(String(f.properties?.kind || ""))) continue;
        const dd = distanceToGeometryM(f.geometry, c.lng, c.lat);
        if (dd < min) min = dd;
      }
      if (isFinite(min)) waterMeters = min;
    } catch { /* leave null */ }
    const slopeDeg = await groundSlopeDeg(c.lng, c.lat);
    // Superseded by a tap or another card while the slope resolved — drop it.
    if (gen !== cardGen) return;
    hideCards(campBox);
    const res = scoreCamp({ slopeDeg, waterMeters, treeCover: tree, land, wetland: wet, searchedMeters });
    const reasons = res.reasons.map((r) => `<li>${esc(r)}</li>`).join("");
    campBox.innerHTML = `
      <div class="card-head">
        <span class="card-title">&#9978; Camp check &mdash; <span class="camp-verdict ${res.verdict}">${res.verdict}</span></span>
        <button class="card-close" type="button" aria-label="Close">&times;</button>
      </div>
      <ul class="card-reasons">${reasons}</ul>
      <div class="card-caveat">Judged at the crosshair, from terrain and map data. Move the map to check another spot &mdash; and always trust your own eyes on the ground.</div>`;
    campBox.classList.remove("hidden");
    campBox.querySelector(".card-close")?.addEventListener("click", closeCampBox);
  }
  document.getElementById("camp-open")?.addEventListener("click", () => { void runCampCheck(); });

  // ---- In season: what this month offers where the map is centred ----
  const closeSeasonBox = () => { cardGen++; seasonBox?.classList.add("hidden"); };
  document.getElementById("season-open")?.addEventListener("click", () => {
    if (!seasonBox) return;
    hideCards(seasonBox);
    const c = map.getCenter();
    const r = seasonReport(new Date().getMonth(), c.lat, c.lng);
    const items = r.items
      .map((it) =>
        `<div class="season-item"><span class="si-icon">${it.icon}</span>` +
        `<span class="si-body"><span class="si-label">${esc(it.label)}</span> — ${esc(it.note)}</span></div>`
      )
      .join("");
    seasonBox.innerHTML = `
      <div class="card-head">
        <span class="card-title">&#128197; ${esc(r.monthName)} &middot; ${esc(r.season)}</span>
        <button class="card-close" type="button" aria-label="Close">&times;</button>
      </div>
      ${items}
      <div class="card-caveat">A seasonal generalisation for your area — local timing, seasons, and licences vary. Confirm the rules before you hunt or fish.</div>`;
    seasonBox.classList.remove("hidden");
    seasonBox.querySelector(".card-close")?.addEventListener("click", closeSeasonBox);
  });

  // ---- Nearby water: named lakes, reservoirs, rivers & creeks, nearest first ----
  const closeLakesBox = () => { cardGen++; lakesBox?.classList.add("hidden"); };
  let lakesGen = 0;
  function renderLakesList(fromYou: boolean, lakes: Lake[]) {
    if (!lakesBox) return;
    const where = fromYou ? "from your location" : "from the map centre";
    const rows = lakes.length
      ? lakes.slice(0, 50).map((l, i) =>
          `<button class="lake-row" data-lake="${i}">
             <span class="lake-name">${esc(l.name)}</span>
             <span class="lake-meta">${esc(l.label || "water")} &middot; ${l.distMi!.toFixed(1)} mi</span>
           </button>`
        ).join("")
      : `<div class="lake-empty">No named water found nearby in this pack.</div>`;
    lakesBox.innerHTML = `
      <div class="card-head">
        <span class="card-title">&#128167; Nearby water</span>
        <button class="card-close" type="button" aria-label="Close">&times;</button>
      </div>
      <div class="card-sub">${lakes.length} within reach, ${where}</div>
      <div class="lake-list">${rows}</div>`;
    lakesBox.classList.remove("hidden");
    lakesBox.querySelector(".card-close")?.addEventListener("click", closeLakesBox);
    lakesBox.querySelectorAll<HTMLElement>("[data-lake]").forEach((el) => {
      el.addEventListener("click", () => {
        const l = lakes[Number(el.dataset.lake)];
        closeLakesBox();
        map.flyTo({ center: [l.lng, l.lat], zoom: Math.max(map.getZoom(), 12) });
        dropGotoPin(map, l.lng, l.lat);
        peekSheet();
      });
    });
  }
  document.getElementById("lakes-open")?.addEventListener("click", async () => {
    if (!lakesBox) return;
    const gen = ++lakesGen;
    hideCards(lakesBox); // supersede any tap card, keep this one
    // Alive = still the current open AND not dismissed. Covers the X button,
    // another card opening, and the panel-manager toggle-close (which just
    // hides the box) — any of them stops the in-flight scan from re-showing it.
    const alive = () => gen === lakesGen && !lakesBox.classList.contains("hidden");
    const setSub = (text: string) => {
      if (!alive()) return;
      const sub = lakesBox.querySelector(".card-sub");
      if (sub) sub.textContent = text;
    };
    lakesBox.innerHTML = `
      <div class="card-head">
        <span class="card-title">&#128167; Nearby water</span>
        <button class="card-close" type="button" aria-label="Close">&times;</button>
      </div>
      <div class="card-sub">Finding your location…</div>`;
    lakesBox.classList.remove("hidden");
    lakesBox.querySelector(".card-close")?.addEventListener("click", closeLakesBox);

    // Prefer a known fix; else try for one; else fall back to the map centre.
    let center = lastFix;
    let fromYou = !!lastFix;
    if (!center) {
      try {
        const f = await getFix();
        center = { lng: f.lng, lat: f.lat };
        noteFix(f);
        fromYou = true;
      } catch {
        center = { lng: map.getCenter().lng, lat: map.getCenter().lat };
        fromYou = false;
      }
    }
    if (!alive()) return;
    setSub("Reading water from the map pack…");
    try {
      const lakes = await nearbyLakes({
        url: packUrl(),
        center: center!,
        maxMi: 80,
        onProgress: (d, t) => { if (t) setSub(`Reading water… ${d}/${t} tiles`); },
      });
      if (!alive()) return;
      renderLakesList(fromYou, lakes);
    } catch (e) {
      if (alive()) setSub(`Couldn't read water: ${e}`);
    }
  });

  // Switch the active map source (called when a downloaded state is selected).
  function switchToSource(t: SwitchTarget) {
    // A map is now loaded, so retract any "no map yet" notice.
    if (noMapNotice) {
      noMapNotice = false;
      setStickyStatus(null);
      setNoPack(false);
    }
    // Drop the protocol's cached instance for this file — after a pack refresh
    // the bytes on disk changed but the URL didn't, and a stale cached header/
    // directory would point at the wrong tile offsets.
    protocol.tiles.delete(t.pmtilesUrl.replace(/^pmtiles:\/\//, ""));
    // The lakes scanner and the place index both cache per URL; drop them too,
    // or after a same-URL refresh they'd serve the old pack's data.
    clearLakesCache();
    resetPlaceIndex();
    PMTILES_URL = t.pmtilesUrl;
    activePackAbbr = t.abbr;
    terrainAvailable = t.hasDem;
    // Point terrain machinery at this state's DEM (or back at the bundled one).
    setDemRoot(t.demUrl ?? null, t.demId ?? "dem");
    const el = document.getElementById("hud-state");
    if (el) el.textContent = t.name;
    // diff:false on a refresh — the style is unchanged (same URL), so a diffed
    // setStyle would keep the old source and its already-loaded stale tiles.
    map.setStyle(buildStyle(currentTheme), { diff: !t.keepView });
    if (!t.keepView) map.jumpTo({ center: t.center, zoom: t.zoom });
    applyThemeUi();
    // Refresh the collar explicitly. `terrainAvailable` just changed, but with
    // keepView there is no jumpTo and so no moveend to trigger it — leaving the
    // elevation cell blank after downloading terrain for the state you are
    // already looking at, or still showing the previous pack's elevation beside
    // the new pack's coordinates.
    updateSlowReadouts();
    // The overlay belongs to the old pack — reload it for the new one.
    mvumCtl?.packChanged();
  }
  // Resource overlay chips (shelter / medical / supply / help; water folded
  // into the Water/Fishing overlay).
  //
  // Scoped to [data-res], NOT to .res-chip: the terrain, public-land and forest
  // -road toggles now share the chip row and the chip class, but they are not
  // resources. Without this they would each toggle a nameless "" resource on
  // every click, persist it to storage, force a second style rebuild, and have
  // their own on/off state overwritten by applyResourceUi.
  const resChips = () => document.querySelectorAll<HTMLElement>(".res-chip[data-res]");
  function applyResourceUi() {
    resChips().forEach((chip) => {
      setToggle(chip, activeResources.has(chip.dataset.res || ""));
    });
  }
  resChips().forEach((chip) => {
    chip.addEventListener("click", () => {
      const cat = chip.dataset.res || "";
      if (activeResources.has(cat)) activeResources.delete(cat);
      else activeResources.add(cat);
      localStorage.setItem("griddown_resources", JSON.stringify([...activeResources]));
      map.setStyle(buildStyle(currentTheme));
      applyResourceUi();
    });
  });
  applyResourceUi();

  // Live coordinate readout (MGRS + lat/long) for the center crosshair.
  const coordsEl = document.getElementById("coords");
  let lastGrid = "";
  let lastLL = "";
  let lastElev = "";
  // The collar's cells are in index.html; look them up once and write
  // textContent thereafter. Rewriting innerHTML every frame reparsed and
  // recreated the nodes on the pan hot path.
  const gridSpan = coordsEl?.querySelector<HTMLElement>(".c-grid") ?? null;
  const llSpan = coordsEl?.querySelector<HTMLElement>(".c-ll") ?? null;
  const elevCell = document.getElementById("collar-elev");
  const elevSpan = elevCell?.querySelector<HTMLElement>(".ce-v") ?? null;
  const decGroup = document.querySelector<SVGGElement>(".dec-mag-group");
  const decLabel = document.querySelector<HTMLElement>(".dec-label");

  function renderCoords() {
    if (gridSpan) gridSpan.textContent = lastGrid;
    if (llSpan) llSpan.textContent = lastLL;
    if (elevSpan) elevSpan.textContent = lastElev;
    // No DEM pack for this state means no elevation to show. Hide the cell
    // rather than leave a dash sitting there — an empty slot reads as "not
    // available here", a permanent placeholder reads as a broken readout.
    elevCell?.classList.toggle("empty", !lastElev);
  }

  /**
   * The declination diagram — the signature of the collar.
   *
   * Two rays from one origin: true north upright with its star, magnetic north
   * splayed by the real local angle, exactly the way a USGS quad draws it in
   * its margin. Positive declination is east of true north, which on screen is
   * clockwise, which is the direction SVG rotate() already turns.
   *
   * Set through the `transform` *attribute* with an explicit rotation origin
   * rather than the CSS `transform` property: CSS transforms on SVG children
   * need `transform-box`/`transform-origin` support that iOS 14 WebKit did not
   * reliably have. The floor is 15.4 now, but the attribute form has worked
   * since SVG 1.1 and still does, so there is nothing to gain by switching.
   */
  function renderDeclination(lat: number, lng: number) {
    if (!decGroup && !decLabel) return;
    // Expired model: say so rather than draw an extrapolated angle with the
    // same confidence as a good one. The compass panel already refuses it, and
    // the collar disagreeing with the compass is the worse of the two outcomes.
    if (!modelValidFor()) {
      decGroup?.setAttribute("transform", "rotate(0 22 27)");
      if (decLabel) decLabel.textContent = "MN model expired";
      return;
    }
    let dec: number;
    try {
      dec = declination(lat, lng);
    } catch {
      return; // outside the model's domain — leave the last good reading up
    }
    // 22,27 is the shared origin of both rays in the SVG's viewBox.
    decGroup?.setAttribute("transform", `rotate(${dec.toFixed(1)} 22 27)`);
    if (decLabel) decLabel.textContent = `MN ${formatDeclination(dec)}`;
  }
  // Coalesce a burst of `move` events into one update per animation frame — the
  // MGRS projection and DOM write then run once per frame, not once per event.
  let coordsRaf = 0;
  function updateCoords() {
    if (coordsRaf) return;
    coordsRaf = requestAnimationFrame(() => {
      coordsRaf = 0;
      const c = map.getCenter();
      lastLL = `${c.lat.toFixed(5)}, ${c.lng.toFixed(5)}`;
      try {
        lastGrid = fmtMgrs(mgrsForward([c.lng, c.lat]));
      } catch {
        lastGrid = "—";
      }
      renderCoords();
    });
  }

  // Sample the local DEM at the crosshair for an elevation readout.
  async function centerElevationFt(): Promise<number | null> {
    if (!terrainAvailable) return null;
    const c = map.getCenter();
    const m = await sampleElevationM(c.lng, c.lat);
    return m == null ? null : m * 3.28084;
  }
  // Coordinates update synchronously on `move`, elevation resolves async — so
  // without a generation token a slow lookup from an earlier position can land
  // after a later one and be displayed beside the *current* lat/lng. A wrong
  // elevation that looks authoritative is worse than none.
  let elevGen = 0;
  async function updateElevation() {
    const gen = ++elevGen;
    const ft = await centerElevationFt();
    if (gen !== elevGen) return; // superseded by a newer position
    lastElev = ft == null ? "" : `${Math.round(ft).toLocaleString()} ft`;
    renderCoords();
  }

  function updateSlowReadouts() {
    const c = map.getCenter();
    renderDeclination(c.lat, c.lng);
    void updateElevation();
  }

  map.on("move", updateCoords);
  map.on("moveend", updateSlowReadouts);
  updateCoords();
  updateSlowReadouts();
  coordsEl?.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(
        `${lastGrid}  (${lastLL})${lastElev ? "  " + lastElev : ""}`
      );
      coordsEl.classList.add("copied");
      setTimeout(() => coordsEl.classList.remove("copied"), 1200);
    } catch {
      /* clipboard unavailable */
    }
  });

  initSky(() => {
    const c = map.getCenter();
    return { lat: c.lat, lng: c.lng };
  });

  // Reads the active pack straight from where states.ts keeps it, so the plant
  // list marks what is recorded in the state you are actually looking at.
  initPlantPanel(() => localStorage.getItem("griddown_active_state") || "");

  void initWaypoints(map);
  initMeasure(map);
  // Read through a getter: terrain availability changes when you switch states.
  initReadiness(() => terrainAvailable);
  initCompass(
    () => {
      const c = map.getCenter();
      return { lat: c.lat, lng: c.lng };
    },
    // Go to the user first when the compass opens, so its needle and
    // declination are for where they actually are, not wherever the map was
    // left. Falls back to the map centre (above) if there's no fix.
    async () => {
      try {
        const f = await locateUser();
        return { lat: f.lat, lng: f.lng };
      } catch {
        return null;
      }
    }
  );
  initViewshed(() => map);
  initSearch({
    map: () => map,
    sourceUrl: () => PMTILES_URL.replace(/^pmtiles:\/\//, ""),
    dropPin: (lng, lat) => dropGotoPin(map, lng, lat),
    // Reveal the map after a jump: drop the bottom sheet out of the way.
    onJump: peekSheet,
  });
  mvumCtl = initMvum({
    map: () => map,
    activeAbbr: () => activePackAbbr,
  });
  // A freshly downloaded overlay should appear without reopening anything.
  setMvumListener(() => mvumCtl?.packChanged());
  initMesh({
    map: () => map,
    // Your fix when there is one. Distances and bearings to teammates were
    // measured from the map centre regardless, so panning to look at terrain
    // turned "Scout 2.4 mi NE" into a reading from wherever the map sat, with
    // nothing on screen saying so. The centre is only the fallback with no fix.
    here: () => {
      if (lastFix) return [lastFix.lng, lastFix.lat];
      const c = map.getCenter();
      return [c.lng, c.lat];
    },
    // Route to a teammate. initRoute runs further down, so this reads the
    // control through a getter rather than capturing it before it exists.
    routeTo: (lng, lat, label) => routeCtl?.routeTo(lng, lat, label),
  });
  initUpdater();
  void initVersion();
  routeCtl = initRoute({
    map: () => map,
    sourceUrl: () => PMTILES_URL.replace(/^pmtiles:\/\//, ""),
    activeAbbr: () => activePackAbbr,
    // A recompute takes its own fix. Report it, or the dot goes on marking the
    // start of the route you just replaced.
    onFix: noteFix,
  });
  // After initRoute: the Save-to-plan button lives in the route panel, and the
  // plan it saves into has to exist by the time that button can be pressed.
  initPlan({
    map: () => map,
    activeAbbr: () => activePackAbbr,
    // Routing a plan through a stop reads the same pack Get there does.
    sourceUrl: () => PMTILES_URL.replace(/^pmtiles:\/\//, ""),
    // Saving a route into a plan hands the map over to the plan.
    clearRoute: () => routeCtl?.clear(),
  });

  /**
   * "Clear route" in the menu, shown only when there is a line to clear.
   *
   * Two things can put one on the map — a route from Get there, and a plan
   * shown from the Plan panel — and each could previously only be taken off
   * again from inside the panel that drew it, which meant first knowing which
   * of the two it was.
   *
   * Synced when the menu is raised rather than watched continuously: the menu
   * has to be open for the button to be seen at all, so anything more is work
   * nobody can observe.
   */
  const clearBtn = document.getElementById("clear-lines") as HTMLButtonElement | null;
  const clearOnMap = document.getElementById("clear-map");
  const syncClearLines = () => {
    const anyLine = !!routeCtl?.hasRoute() || hasShownPlan();
    if (clearBtn) clearBtn.hidden = !anyLine;
    // The on-map one has the extra condition the recompute button has: it is
    // only the thing you would reach for when nothing is covering the map.
    clearOnMap?.classList.toggle("hidden", !anyLine || anyPanelOpen());
    // Whether anything is covering the map, for the CSS that has to know. On a
    // phone a panel is the whole screen, and "Save stop here" reads the
    // crosshair at the centre of a map you cannot see — so the placement bar
    // steps aside until the panel closes rather than offering a blind save.
    document.body.classList.toggle("panel-open", anyPanelOpen());
  };
  const clearEverything = () => {
    routeCtl?.clear();
    clearShownPlan();
    syncClearLines();
    toast("Route cleared.", "success");
  };
  clearBtn?.addEventListener("click", clearEverything);
  clearOnMap?.addEventListener("click", clearEverything);
  document.getElementById("hud-toggle")?.addEventListener("click", syncClearLines);
  onPanelChange = syncClearLines;
  syncClearLines();
  initKit();
  initPrint({
    getMap: () => map,
    // Paper is always the light theme — dark maps waste ink and scan badly.
    printStyle: () => buildStyle("light"),
    regionName: () => document.getElementById("hud-state")?.textContent || "",
  });
  // Opening any panel drops the phone menu out of the way — peekSheet is
  // already exactly that, and is a no-op on a desktop.
  initPanels(peekSheet, () => onPanelChange?.());

  void initStateLibrary(switchToSource);
}

/**
 * Set a toggle button's visual state and its announced state together.
 *
 * The `.on`/`.off` classes are the only cue these buttons had, and the
 * difference between them is a fill and 0.5 opacity — which a screen reader
 * cannot see and increased-contrast mode flattens. Keeping `aria-pressed`
 * beside the class means the two can never drift apart.
 */
function setToggle(el: Element | null | undefined, on: boolean) {
  if (!el) return;
  el.classList.toggle("on", on);
  el.classList.toggle("off", !on);
  el.setAttribute("aria-pressed", String(on));
}

/** What the Display setting asks for, before night vision has its say. */
let wantedTheme: ResolvedTheme = "dark";
const nightVisOn = () => localStorage.getItem("griddown_nightvis") === "1";

/** Switch day/night colours. A no-op when nothing changes, so "Auto" can call
 *  it every minute without rebuilding the style.
 *
 *  Night vision always gets the night palette: its red is a filter laid over
 *  whatever is drawn, so over day colours it would be a full-brightness red
 *  screen — the opposite of what it is for. */
function setTheme(want: ResolvedTheme) {
  wantedTheme = want;
  const t: ResolvedTheme = nightVisOn() ? "dark" : want;
  if (t === currentTheme) return;
  currentTheme = t;
  if (map) map.setStyle(buildStyle(currentTheme));
  applyThemeUi();
}

// --- HUD wiring: day/night + terrain toggles ---
function applyThemeUi() {
  const t = THEME[currentTheme];
  document.body.style.background = t.bg;
  // The whole app follows the map: `body.day` swaps the colour tokens in
  // styles.css, so panels, menu and collar go light with it. Before this only
  // the map changed, leaving every panel dark in daylight.
  document.body.classList.toggle("day", currentTheme === "light");
  // Overlay chips show enabled with the green `.on` fill and disabled dimmed via
  // `.off` — the same convention as the resource chips and Forest roads, so an
  // enabled Terrain looks like an enabled Shelter.
  const terrBtn = document.getElementById("terrain-toggle");
  if (terrBtn) {
    terrBtn.textContent = "△ Terrain";
    terrBtn.title = terrainOn ? "Terrain: on" : "Terrain: off";
    setToggle(terrBtn, terrainOn);
    terrBtn.classList.toggle("hidden", !terrainAvailable);
  }
  const plBtn = document.getElementById("publicland-toggle");
  if (plBtn) {
    plBtn.title = publicLandOn ? "Public land: on" : "Public land: off";
    setToggle(plBtn, publicLandOn);
  }
  const fishBtn = document.getElementById("fishing-toggle");
  if (fishBtn) {
    fishBtn.title = fishingOn ? "Water: on — tap water to identify" : "Water: off";
    setToggle(fishBtn, fishingOn);
  }
  const wildBtn = document.getElementById("wildfood-toggle");
  if (wildBtn) {
    wildBtn.title = wildfoodOn ? "Wild food: on — tap land to identify" : "Wild food: off";
    setToggle(wildBtn, wildfoodOn);
  }
  const batBtn = document.getElementById("battery-toggle");
  if (batBtn) {
    batBtn.title = batteryOn
      ? "Battery saver: on (dimmed, terrain off)"
      : "Battery saver: off";
    // `.on` as well as `.off`, like every sibling toggle: without it an enabled
    // Battery saver rendered in the neutral state, indistinguishable from off.
    setToggle(batBtn, batteryOn);
    const glyph = batBtn.querySelector(".hud-icon-glyph");
    if (glyph && !glyph.firstChild) glyph.innerHTML = ICON_BATTERY;
  }
  document.body.classList.toggle("battery", batteryOn);
  // Legend rows for the overlay only make sense while it's on.
  document.querySelectorAll<HTMLElement>(".legend-row.publicland").forEach((el) => {
    el.classList.toggle("hidden", !publicLandOn);
  });
  document.querySelectorAll<HTMLElement>(".legend-row.fishing").forEach((el) => {
    el.classList.toggle("hidden", !fishingOn);
  });
  document.querySelectorAll<HTMLElement>(".legend-row.wildfood").forEach((el) => {
    el.classList.toggle("hidden", !wildfoodOn);
  });
  const fs = document.querySelector<HTMLElement>(".swatch.forest");
  const ts = document.querySelector<HTMLElement>(".swatch.trail");
  const cs = document.querySelector<HTMLElement>(".swatch.contour");
  if (fs) fs.style.borderTopColor = t.forest;
  if (ts) ts.style.borderTopColor = t.trail;
  if (cs) cs.style.borderTopColor = t.contour;
}

// --- Network indicator: proves the map does NOT depend on the internet ---
function refreshNetStatus() {
  const dot = document.getElementById("net-dot");
  const label = document.getElementById("net-label");
  if (!dot || !label) return;
  if (stickyStatus) {
    label.textContent = stickyStatus;
    return;
  }
  if (navigator.onLine) {
    dot.className = "dot online";
    label.textContent = "online · map is local";
  } else {
    dot.className = "dot offline";
    label.textContent = "OFFLINE · fully operational";
  }
}
window.addEventListener("online", refreshNetStatus);
window.addEventListener("offline", refreshNetStatus);
refreshNetStatus();

// --- First-run placeholder ---

// --- Bottom sheet (phones only) ---

/** Must match the breakpoint the sheet styles are written against. */
const PHONE = "(max-width: 700px)";
function isPhone(): boolean {
  return window.matchMedia(PHONE).matches;
}

// Two rest positions: the menu is either up or minimized to its grip. A middle
// "half" stop was dropped when the sheet was made to fit its content — a
// content-height sheet and a half-stop body cap fight each other, and with the
// legend moved off the menu the whole thing fits on screen at once anyway.
type SheetState = "sheet-peek" | "sheet-full";
const SHEET_STATES: SheetState[] = ["sheet-peek", "sheet-full"];

/**
 * Mirror the menu's collapsed state onto <body>.
 *
 * The scale bars and coordinate readout are lifted to clear the sheet, and have
 * to drop back when it is hidden. They aren't inside the HUD, so CSS can only
 * reach them from an ancestor. `:has()` would do it, and since the floor moved to
 * iOS 15.4 it is available — but a body class costs nothing to match and has
 * never failed, so it stays.
 */
function syncMenuHidden(hud: HTMLElement | null) {
  const collapsed = !!hud?.classList.contains("collapsed");
  document.body.classList.toggle("menu-hidden", collapsed);
  // The hamburger controls the menu body but never said so; the legend's
  // collapsible and the command bar's More both keep aria-expanded honest.
  document.getElementById("hud-toggle")?.setAttribute("aria-expanded", String(!collapsed));
}

function setSheet(hud: HTMLElement, state: SheetState) {
  hud.classList.remove(...SHEET_STATES);
  hud.classList.add(state);
  // Drop the transform a drag left behind, so the class governs again.
  hud.style.transform = "";
  // The closed sheet is pushed off-screen by a transform alone, which hides it
  // visually but leaves all ~25 of its controls focusable and announceable —
  // so swiping through the map screen with VoiceOver walked the entire closed
  // menu first, and a keyboard tab fell into it. Take it out of the tree too.
  const parked = state === "sheet-peek";
  hud.toggleAttribute("inert", parked);
  hud.setAttribute("aria-hidden", String(parked));
  syncMoreButton(hud);
}

/** Keep More's lit state and aria-expanded honest, however the sheet moved. */
function syncMoreButton(hud: HTMLElement) {
  const more = document.getElementById("cmd-more");
  if (!more) return;
  const open = hud.classList.contains("sheet-full");
  more.classList.toggle("on", open);
  more.setAttribute("aria-expanded", String(open));
}

/**
 * The phone command bar.
 *
 * Find / Get there / Mark do not own their panels — they forward a click to
 * the canonical button still sitting in the menu. That button is what
 * panels.ts keys on (toggle-to-close, close-the-others) and what each panel
 * module listens to, so both keep working untouched and there is exactly one
 * definition of what "Find" does.
 *
 * More drives the existing sheet through setSheet(), so the drag positions stay
 * the single source of truth for where the menu rests.
 */
function setupCmdBar(hud: HTMLElement) {
  const bar = document.getElementById("cmdbar");
  if (!bar) return;

  bar.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement | null)?.closest?.<HTMLElement>(".cmd");
    if (!btn) return;

    // Every slot in this bar leaves exactly one thing showing. The menu and the
    // panels are separate layers that each only knew how to close their own
    // kind, so without this you could stack the menu on top of an open panel and
    // have two bar buttons lit at once.
    if (btn.id === "cmd-more") {
      const open = hud.classList.contains("sheet-full");
      // More closes a panel first: if something was up, the menu is what you
      // asked for, so the panel goes.
      if (!open && anyPanelOpen()) closeAllPanels();
      setSheet(hud, open ? "sheet-peek" : "sheet-full");
      return;
    }

    const target = btn.dataset.forward;
    if (!target) return;
    // Drop the menu before opening a panel. panels.ts already closes the other
    // panels; the menu is the layer it cannot see.
    if (hud.classList.contains("sheet-full")) setSheet(hud, "sheet-peek");
    document.getElementById(target)?.click();
  });

  syncMoreButton(hud);
  watchKeyboard();
}

/**
 * Get the dock out of the way while the software keyboard is actually up.
 *
 * Driven by visualViewport, not by focus. Focus was the wrong signal: the Find
 * and Get-there panels focus their input the moment they open (search.ts:408,
 * route.ts:550), so on a desktop — where there is no software keyboard at all —
 * pressing Find made the whole bottom dock disappear.
 *
 * visualViewport is the real thing. WKWebView does not resize the *layout*
 * viewport for the keyboard, which is the whole problem, but it does shrink the
 * visual one — so comparing the two detects a keyboard and nothing else. On a
 * desktop the two are equal and this never fires. Supported since iOS 13, and
 * absent means no software keyboard to worry about.
 */
function watchKeyboard() {
  const vv = window.visualViewport;
  if (!vv) return;
  const sync = () => {
    // A generous threshold: pinch-zoom and browser chrome move this by a little,
    // a keyboard moves it by a lot.
    document.body.classList.toggle("kbd-open", vv.height < window.innerHeight - 120);
  };
  vv.addEventListener("resize", sync);
  sync();
}

/**
 * Drop the bottom sheet out of the way, so a place the app just moved to is
 * actually visible instead of hidden behind the menu.
 *
 * Phone only — on desktop the menu is a side panel and doesn't cover the map.
 * Deliberately NOT persisted: this is a temporary get-out-of-the-way for a
 * search jump, not the user choosing peek as their resting position, so a
 * reload still restores the height they last set.
 */
function peekSheet() {
  const hud = document.getElementById("hud");
  if (!hud || !isPhone()) return;
  // Through setSheet, not by hand: it also sets `inert`/`aria-hidden`, and
  // duplicating the class juggling here parked the sheet off-screen with all
  // ~25 of its controls still focusable and in the accessibility tree.
  setSheet(hud, "sheet-peek");
}

/**
 * Drag-to-move for the phone bottom sheet.
 *
 * Driven by a transform, not by height. Animating height relaid out the whole
 * menu on every frame of a drag, which is what made it feel rough; a transform
 * is composited and never touches layout.
 *
 * Two rest positions: open (fits the content, which scrolls if it's taller than
 * the screen) or minimized to the grip strip. A drag or flick moves between
 * them; a flick carries one stop the way it was thrown.
 */
function setupSheet(hud: HTMLElement) {
  const grip = document.getElementById("hud-grip");
  const bar = document.getElementById("hud-bar");
  if (!grip || !bar) return;

  // The menu starts closed on a phone, every time. It is a drawer behind More
  // now, not a resting panel, so restoring "open" from a previous session would
  // launch the app with the map covered.
  hud.classList.add(isPhone() ? "sheet-peek" : "sheet-full");

  // The desktop panel's collapsed state means nothing to a sheet, and a choice
  // made on a desktop must not arrive on the phone as a menu that will not
  // open. The sheet's own resting position is the only state here.
  //
  // Re-checked whenever the breakpoint is crossed, not just at startup: an
  // iPhone in landscape is 844px wide, which is the desktop layout with a
  // working ☰. Collapse it there, rotate back to portrait, and `menu-hidden`
  // would still be on <body> — dropping the scale bar and coordinates back
  // underneath the sheet, the exact overlap the sheet exists to avoid.
  const phoneQuery = window.matchMedia(PHONE);
  const dropDesktopState = () => {
    if (!phoneQuery.matches) {
      // Leaving the phone layout: the parked sheet's inert and aria-hidden
      // have to go with it. Nothing else clears them, so a phone started in
      // portrait (peek, inert) and turned to landscape showed the desktop side
      // menu with every control in it — ☰ included — ignoring taps, and the
      // command bar that could have reopened it is hidden above 700px.
      if (hud.classList.contains("sheet-peek")) setSheet(hud, "sheet-full");
      return;
    }
    hud.classList.remove("collapsed");
    document.body.classList.remove("menu-hidden");
    // Entering the phone layout means the menu becomes a drawer behind More, so
    // it starts closed — otherwise rotating an iPhone out of landscape (844px,
    // the desktop layout) lands you in portrait with the menu covering the map.
    if (!hud.classList.contains("sheet-peek")) setSheet(hud, "sheet-peek");
  };
  dropDesktopState();
  // addEventListener on MediaQueryList is Safari 14+; addListener is the
  // deprecated form for anything older. Nothing older is supported any more
  // (the floor is iOS 15.4), but the fallback costs nothing.
  if (typeof phoneQuery.addEventListener === "function") {
    phoneQuery.addEventListener("change", dropDesktopState);
  } else if (typeof (phoneQuery as any).addListener === "function") {
    (phoneQuery as any).addListener(dropDesktopState);
  }

  /** Distance a finger must travel before this counts as a drag, not a tap. */
  const DRAG_SLOP = 4;

  let startY = 0;
  /** How far the sheet was pushed down when the drag began, in px. */
  let startShift = 0;
  let moved = false;
  /** Rest positions in order, shallowest first. Index arithmetic below. */
  const STOPS: SheetState[] = ["sheet-full", "sheet-peek"];
  /** Which stop the drag began at, so a flick moves exactly one from there. */
  let startStop = 0;
  /** Last sample, for velocity. */
  let lastY = 0;
  let lastT = 0;
  let velocity = 0;

  /**
   * A flick is a deliberate throw rather than a slow drag, in px/ms.
   *
   * Below this the sheet settles wherever it was let go, which is what you want
   * when placing it carefully. Above it, the gesture means "next stop, that
   * way" — and it has to, because a fast flick barely moves the sheet before
   * the finger lifts, so position alone would leave it where it started.
   */
  const FLICK = 0.45;

  /** Which stop a given shift is nearest, by how much of the sheet shows. */
  // Index into STOPS. As a fraction of the sheet's own height, so it's right
  // whatever the content height is: below half shown → minimize, else open.
  const stopAt = (shift: number) => {
    const shown = (hud.offsetHeight - shift) / Math.max(1, hud.offsetHeight);
    return shown < 0.5 ? 1 : 0; // 1 = peek, 0 = full
  };

  /** Height of the collar + command bar, which the sheet rests on top of. */
  const dockH = () => document.getElementById("dock")?.offsetHeight ?? 0;

  /**
   * How far the sheet is currently pushed down.
   *
   * Untranslated it sits on the dock, not on the bottom of the screen, so its
   * top would be at `innerHeight - dock - height`. Anything below that is the
   * shift. Leaving the dock out here made every drag start from a shift of
   * -dock, so the sheet jumped by that much on touch-down.
   */
  const currentShift = () =>
    hud.getBoundingClientRect().top -
    (window.innerHeight - dockH() - hud.offsetHeight);
  /**
   * Which pointer owns the drag, or null when idle.
   *
   * A second finger must not take over. Without this it would overwrite the
   * origin — so the first finger's next move would jump the sheet by the gap
   * between the two — and then lifting either one would end the drag, leaving
   * the still-held finger doing nothing.
   */
  let activeId: number | null = null;
  /** How far down the sheet may be dragged. Snapshotted at pointer-down — see
   *  the note there on why this is not re-read per frame. */
  let dragLimit = 0;

  const down = (e: PointerEvent) => {
    if (!isPhone()) return;
    if (activeId !== null) return;
    activeId = e.pointerId;
    moved = false;
    startY = e.clientY;
    startShift = currentShift();
    startStop = stopAt(startShift);
    // Measured once per gesture, not once per frame. `offsetHeight` read right
    // after the previous move wrote `style.transform` forces WebKit to flush
    // style and layout — on every pointermove of a drag, which is the one place
    // this sheet is supposed to cost nothing but a composite. Both terms are
    // fixed for the duration of a gesture, and `down` already snapshots
    // `startShift`/`startStop` on the same assumption.
    dragLimit = hud.offsetHeight + dockH();
    lastY = e.clientY;
    lastT = e.timeStamp;
    velocity = 0;
    // Pin the sheet where it actually is before killing the transition. Caught
    // mid-animation, `dragging` would otherwise snap it straight to the class's
    // target — a jump on touch-down, then a second jump back on the first move.
    hud.style.transform = `translateY(${startShift}px)`;
    hud.classList.add("dragging");
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const move = (e: PointerEvent) => {
    if (e.pointerId !== activeId) return;
    const dy = e.clientY - startY;
    // Ignore the first few pixels so a tap on the bar doesn't nudge the sheet.
    if (!moved && Math.abs(dy) < DRAG_SLOP) return;
    moved = true;

    // Only the transform changes, so this costs a composite and no layout —
    // which is the whole reason the sheet moves instead of resizing.
    // At rest the sheet is entirely off-screen (More reopens it), so a drag
    // down has nothing it needs to leave showing — and it has to clear the dock
    // as well as its own height to get there.
    const shift = Math.max(0, Math.min(dragLimit, startShift + dy));
    hud.style.transform = `translateY(${shift}px)`;

    // Sampled per move rather than averaged over the whole gesture: a drag that
    // pauses and then flicks should be read as a flick, not as its slow mean.
    const dt = e.timeStamp - lastT;
    if (dt > 0) velocity = (e.clientY - lastY) / dt;
    lastY = e.clientY;
    lastT = e.timeStamp;
  };

  const up = (e: PointerEvent) => {
    if (e.pointerId !== activeId) return;
    activeId = null;

    if (!moved) {
      hud.classList.remove("dragging");
      // A tap, not a drag. Leave the resting position alone.
      hud.style.transform = "";
      return;
    }

    // A throw goes one stop the way it was thrown; anything slower settles
    // where it was let go. Thresholds rather than the peek height, because the
    // peek is defined in CSS with a safe-area inset in it and re-deriving that
    // here is how the two drift apart.
    const target =
      Math.abs(velocity) > FLICK
        ? Math.max(0, Math.min(STOPS.length - 1, startStop + (velocity > 0 ? 1 : -1)))
        : stopAt(currentShift());
    settle(STOPS[target]);
  };

  /**
   * Animate to a rest position over a time that suits the distance.
   *
   * A fixed duration has to be a compromise, and reads as both: sluggish
   * nudging the sheet a few pixels, abrupt throwing it the height of the
   * screen. The end position is measured rather than computed — the stops are
   * defined in CSS, in dvh and safe-area insets, and duplicating that
   * arithmetic here is how the two quietly stop agreeing.
   */
  function settle(state: SheetState) {
    const from = currentShift();
    // Read the target with the transition still suppressed, then put the sheet
    // back where it was before letting it animate. One forced layout, once, on
    // release.
    setSheet(hud, state); // also clears the transform the drag left behind
    const to = currentShift();
    hud.style.transform = `translateY(${from}px)`;
    void hud.offsetHeight; // flush, so the line below animates from `from`

    const ms = Math.max(180, Math.min(420, 180 + Math.abs(to - from) * 0.55));
    hud.style.transitionDuration = `${Math.round(ms)}ms`;
    hud.classList.remove("dragging");
    hud.style.transform = "";
    window.setTimeout(() => {
      hud.style.transitionDuration = "";
    }, ms + 60);
  }

  for (const el of [grip, bar]) {
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  }
}

// --- Welcome screen (first run) + Map library panel open/close ---
function initChrome() {
  // The screen-mode icons, painted here rather than left to start(): index.html
  // ships their boxes empty (icons.ts says why they are drawn), and applyThemeUi
  // runs late in an async start() — if that throws first, the row would stay
  // blank. applyThemeUi corrects the theme icon once the saved theme is known.
  const paint = (id: string, icon: string) => {
    const glyph = document.querySelector(`#${id} .hud-icon-glyph`);
    if (glyph && !glyph.firstChild) glyph.innerHTML = icon;
  };
  paint("display-open", ICON_DISPLAY);
  initCautions();
  initDisplay({
    getWhere: () => {
      const c = map?.getCenter();
      return c ? { lat: c.lat, lng: c.lng } : { lat: 39.83, lng: -98.58 };
    },
    // Auto can flip at sunset with nobody touching the app; a style rebuild
    // in the middle of a pan or pinch is jarring, so wait for it to settle.
    onTheme: (t) => {
      if (map && map.isMoving()) map.once("moveend", () => setTheme(t));
      else setTheme(t);
    },
  });
  // Paint the saved colours now, not when start() gets to it: start() first
  // awaits the region load and a Tauri round trip, so a Day user saw the night
  // panels flash up on every launch — and kept them if that load failed.
  // start() re-resolves against the region centre once it knows it.
  wantedTheme = initialTheme({ lat: 39.83, lng: -98.58 });
  currentTheme = nightVisOn() ? "dark" : wantedTheme;
  applyThemeUi();
  paint("battery-toggle", ICON_BATTERY);
  refreshSkyIcon();
  // Menu collapse toggle (☰) — hides everything but the bar; choice persists.
  const hud = document.getElementById("hud");
  if (hud && localStorage.getItem("griddown_menu_collapsed") === "1") {
    hud.classList.add("collapsed");
  }
  syncMenuHidden(hud);

  document.getElementById("hud-toggle")?.addEventListener("click", () => {
    // Same meaning on both: ☰ hides the menu completely. On a phone that turns
    // the bottom sheet back into the corner pill (see the sheet styles).
    const collapsed = hud?.classList.toggle("collapsed");
    localStorage.setItem("griddown_menu_collapsed", collapsed ? "1" : "0");
    syncMenuHidden(hud);
  });
  if (hud) {
    setupSheet(hud);
    setupCmdBar(hud);
  }

  // Legend card on the map: collapse it to a title bar and back, remembered.
  const legend = document.getElementById("map-legend");
  const legendToggle = document.getElementById("legend-toggle");
  if (legend && legendToggle) {
    if (localStorage.getItem("griddown_legend") === "0") legend.classList.add("collapsed");
    const syncCaret = () =>
      legendToggle.setAttribute("aria-expanded", String(!legend.classList.contains("collapsed")));
    syncCaret();
    legendToggle.addEventListener("click", () => {
      const collapsed = legend.classList.toggle("collapsed");
      localStorage.setItem("griddown_legend", collapsed ? "0" : "1");
      syncCaret();
    });
  }

  const welcome = document.getElementById("welcome");
  if (welcome && !localStorage.getItem("griddown_welcomed")) {
    welcome.classList.remove("hidden");
    // It is a modal dialog; put focus in it so a screen reader starts there.
    document.getElementById("welcome-start")?.focus({ preventScroll: true });
  }
  const dismissWelcome = () => {
    localStorage.setItem("griddown_welcomed", "1");
    welcome?.classList.add("hidden");
  };
  // The big button goes straight to the one thing a new user must do while
  // they still have signal, rather than leaving them to find Map packs.
  document.getElementById("welcome-start")?.addEventListener("click", () => {
    dismissWelcome();
    document.getElementById("states-open")?.click();
  });
  document.getElementById("welcome-skip")?.addEventListener("click", dismissWelcome);

  // Start-here prompts: the banner on the map and the menu's first item both
  // open Map packs, by clicking the real button so panels.ts stays the owner.
  document.getElementById("nopack-banner")?.addEventListener("click", () => {
    document.getElementById("states-open")?.click();
  });
  document.getElementById("nopack-menu")?.addEventListener("click", () => {
    document.getElementById("states-open")?.click();
  });

  const panel = document.getElementById("states-panel");
  document.getElementById("states-open")?.addEventListener("click", () =>
    panel?.classList.remove("hidden")
  );
  document.getElementById("states-close")?.addEventListener("click", () =>
    panel?.classList.add("hidden")
  );

  // Red night-vision mode (preserves night vision; persists across launches).
  const nvBtn = document.getElementById("nightvis-toggle");
  function applyNightVis(on: boolean) {
    document.body.classList.toggle("nightvis", on);
    setToggle(nvBtn, on);
    if (nvBtn) {
      const glyph = nvBtn.querySelector(".hud-icon-glyph");
      if (glyph) glyph.innerHTML = on ? ICON_NIGHTVIS_ON : ICON_NIGHTVIS_OFF;
      nvBtn.title = on ? "Night vision: on" : "Night vision (red)";
    }
  }
  applyNightVis(localStorage.getItem("griddown_nightvis") === "1");
  nvBtn?.addEventListener("click", () => {
    const on = !document.body.classList.contains("nightvis");
    localStorage.setItem("griddown_nightvis", on ? "1" : "0");
    applyNightVis(on);
    setTheme(wantedTheme);
  });

  initHandbook();
}
initChrome();

void start();

#!/usr/bin/env node
// Build public/plants.json from tools/plants-curated.json + USDA PLANTS.
//
//   node tools/fetch_plants.mjs                # data only, no image download
//   node tools/fetch_plants.mjs --images       # also fetch public-domain photos
//   node tools/fetch_plants.mjs --states-only  # refresh distribution only; keep
//                                              # every image entry exactly as is
//
// The split matters: the curated file is human judgement (is it edible, what
// kills you, what is it confused with) and this tool only adds facts (where it
// grows, what it looks like). Never hand-edit the output.
//
// Two things this tool will not do:
//
//   * It will not download a copyrighted image. USDA's image gallery mixes
//     public-domain USDA photographs with images whose photographers retain
//     copyright — of the ten pictures of water hemlock, six are copyrighted.
//     The API exposes a per-image `Copyright` boolean and we honour it, because
//     this app is redistributed as a binary.
//
//   * It will not take a Wikimedia image unless the licence is Public Domain,
//     CC0 or "No restrictions". Commons is mostly CC BY-SA, which is share-alike
//     and a different proposition for a bundled binary, so those are skipped
//     even though they are freely viewable. Used only for the six entries USDA
//     cannot supply: fungi are absent from PLANTS entirely, and every skunk
//     cabbage photograph there is copyrighted.
//
//   * It will not invent distribution. States come from USDA's own per-taxon
//     distribution (the data behind each profile's range map), which covers all
//     fifty states and DC. It replaced the per-state checklist export, which
//     covered 18 states and was badly incomplete in some of those — 77 species
//     for all of Pennsylvania — so ramps came out "recorded" in North Dakota and
//     Oklahoma and nowhere they actually grow. A taxon USDA does not hold (the
//     fungi) gets an empty range, which the app treats as "unknown, show it
//     anyway". A lookup that FAILS stops the run instead: writing an empty range
//     for a network error would quietly erase real presence.
//
// Presence is matched at GENUS level for hazards on purpose. If any Cicuta
// grows in Oregon then water hemlock is a hazard in Oregon, and narrowing that
// to one species would drop real risk on a technicality.
//
// An edible named to species is the opposite case, and is matched at SPECIES
// level. Genus matching there overclaims in the dangerous direction: every
// western onion made ramps (Allium tricoccum, an eastern woodland plant)
// "recorded" across the West, which is where false hellebore and death camas
// grow. Telling someone a food plant is here when it isn't is the error that
// gets the lookalike eaten, so an edible gets only the states USDA lists for
// that species.

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const API = "https://plantsservices.sc.egov.usda.gov/api";
const COMMONS = "https://commons.wikimedia.org/w/api.php";
/** Licences we will redistribute inside a shipped binary. Nothing share-alike. */
const FREE_LICENCES = /^(public domain|cc0|no restrictions)/i;
/**
 * Commons categories are not photo albums. A species category holds postage
 * stamps, Victorian engravings, spore diagrams, distribution maps and herbarium
 * sheets alongside the field photographs — the first pass pulled a Belarusian
 * postage stamp as a picture of a puffball, and an 1800s plate as a morel.
 * Neither is what somebody standing over a mushroom needs.
 */
const NOT_A_PHOTOGRAPH =
  /stamp|coin|banknote|illustration|drawing|engraving|lithograph|plate[ _.]|figure|diagram|chart|\bmap\b|herbarium|specimen|microscop|spore print|logo|coat of arms|sculpt|painting|artwork|\bt\._?\d|coloured figures|bhl\d|annual report|manual of|bilderatlas|atlas|flora danica|\bmenu\b|botany for students|edible mushrooms of|\bplates?\b|woodcut|watercolou?r/i;
const UA = "GridDown/1.1 (offline map app; plant safety reference)";
const IMG_HOST = "https://plants.sc.egov.usda.gov";
const OUT_JSON = "public/plants.json";
const OUT_IMG = "public/plantimg";
const WANT_IMAGES = process.argv.includes("--images");
const STATES_ONLY = process.argv.includes("--states-only");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJSON(url, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(90_000) });
      if (r.ok) return await r.json();
      if (r.status === 404) return null;
    } catch {
      /* retry */
    }
    await sleep(1000 * (i + 1));
  }
  return null;
}

/** getJSON for lookups that feed a range: a 404 is an answer (null), anything
 *  else that fails is not, and stops the run rather than becoming "absent". */
async function getJSONStrict(url) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(90_000) });
      if (r.ok) return await r.json();
      if (r.status === 404) return null;
    } catch {
      /* retry */
    }
    await sleep(1000 * (i + 1));
  }
  throw new Error(`lookup failed: ${url}`);
}

const curated = JSON.parse(readFileSync("tools/plants-curated.json", "utf8"));
const plants = curated.plants;
console.log(`curated: ${plants.length} plants`);

// ---- 1. State distribution ------------------------------------------------
/** USDA state name -> postal abbreviation: the fifty states and DC, which is
 *  what the map packs cover. Territories and Canadian provinces are dropped. */
const US = {
  Alabama: "AL", Alaska: "AK", Arizona: "AZ", Arkansas: "AR", California: "CA",
  Colorado: "CO", Connecticut: "CT", Delaware: "DE", "District of Columbia": "DC",
  Florida: "FL", Georgia: "GA", Hawaii: "HI", Idaho: "ID", Illinois: "IL",
  Indiana: "IN", Iowa: "IA", Kansas: "KS", Kentucky: "KY", Louisiana: "LA",
  Maine: "ME", Maryland: "MD", Massachusetts: "MA", Michigan: "MI", Minnesota: "MN",
  Mississippi: "MS", Missouri: "MO", Montana: "MT", Nebraska: "NE", Nevada: "NV",
  "New Hampshire": "NH", "New Jersey": "NJ", "New Mexico": "NM", "New York": "NY",
  "North Carolina": "NC", "North Dakota": "ND", Ohio: "OH", Oklahoma: "OK",
  Oregon: "OR", Pennsylvania: "PA", "Rhode Island": "RI", "South Carolina": "SC",
  "South Dakota": "SD", Tennessee: "TN", Texas: "TX", Utah: "UT", Vermont: "VT",
  Virginia: "VA", Washington: "WA", "West Virginia": "WV", Wisconsin: "WI",
  Wyoming: "WY",
};
const covered = Object.values(US);

const plainName = (html) => String(html || "").replace(/<[^>]+>/g, "").trim();

const profiles = new Map();
/** A PLANTS profile by symbol, cached. A synonym's symbol returns the accepted
 *  taxon's profile, which is the one whose range we want. */
async function profile(symbol) {
  if (!profiles.has(symbol)) {
    profiles.set(symbol, await getJSONStrict(`${API}/PlantProfile?symbol=${encodeURIComponent(symbol)}`));
  }
  return profiles.get(symbol);
}

/**
 * The US states USDA records a taxon in. For a genus this is USDA's own rollup
 * of every species and variety under it — exactly the genus-level presence the
 * hazards want, without our having to enumerate the species.
 *
 * The endpoint returns a CSV of state and county rows; only the state column is
 * read. Anything that is not that CSV is a failed lookup and throws.
 */
async function distributionOf(profileId) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(`${API}/PlantProfile/getDownloadDistributionDocumentation`, {
        method: "POST",
        headers: { "User-Agent": UA, "Content-Type": "application/json" },
        body: JSON.stringify({ MasterId: profileId }),
        signal: AbortSignal.timeout(120_000),
      });
      const text = (await r.text()).replace(/^\uFEFF/, "");
      if (r.ok && text.startsWith("Distribution Data")) {
        const found = new Set();
        for (const line of text.split(/\r?\n/).slice(2)) {
          const [, country, state] = line.split(",");
          if (country === "United States" && US[state]) found.add(US[state]);
        }
        return found;
      }
    } catch {
      /* retry */
    }
    await sleep(1500 * (i + 1));
  }
  throw new Error(`distribution lookup failed for profile ${profileId}`);
}

/**
 * The PLANTS symbol for a genus name, or null if PLANTS has no such genus.
 *
 * Not every genus a curated entry names exists in PLANTS as a genus: USDA keeps
 * the Toxicoscordion death camases as synonyms inside Zigadenus. Then the
 * genus is found through one of its species, whose profile resolves to the
 * accepted name and carries its accepted genus among its ancestors.
 */
async function genusSymbol(name) {
  const hits = (await getJSONStrict(`${API}/PlantSearch?searchText=${encodeURIComponent(name)}`)) ?? [];
  const named = hits
    .map((h) => h.Plant)
    .filter((pl) => pl && plainName(pl.ScientificName).split(" ")[0].toLowerCase() === name);
  const genus = named.find((pl) => pl.Rank === "Genus");
  if (genus) return genus.Symbol;
  const species = named.find((pl) => pl.Rank === "Species");
  if (!species) return null;
  const prof = await profile(species.Symbol);
  return prof?.Ancestors?.find((a) => a.Rank === "Genus")?.Symbol ?? null;
}

/**
 * Where a curated entry is recorded. Edibles named to a species are matched at
 * species level, everything else at genus level — see the header for why the
 * two directions of error are not equally bad.
 */
async function statesFor(p) {
  const edible = p.verdict === "edible" || p.verdict === "edible-with-care";
  const binomial = !/spp\.|\//.test(p.scientific);
  const symbols = new Set();
  if (edible && binomial) {
    symbols.add(p.symbol);
  } else {
    // Genus entries carry a genus in `scientific` ("Zigadenus / Toxicoscordion
    // spp."); take every genus named before or after the slash.
    const genera = String(p.scientific)
      .split("/")
      .map((x) => x.trim().split(" ")[0].toLowerCase())
      .filter(Boolean);
    for (const g of new Set(genera)) {
      const sym = await genusSymbol(g);
      if (sym) symbols.add(sym);
    }
  }
  const found = new Set();
  for (const sym of symbols) {
    const prof = await profile(sym);
    if (!prof?.Id) continue; // not held by PLANTS at all
    for (const st of await distributionOf(prof.Id)) found.add(st);
  }
  return [...found].sort();
}

/** genus (lowercase) -> Map of species symbol -> scientific name.
 *  Used to find a photograph when the curated entry is a genus: USDA hangs its
 *  images off SPECIES profiles, so a genus symbol like ZIGAD has none even
 *  though its species do. Built from the per-state checklist export, which is
 *  patchy as a range but fine as a list of species to try for a picture. */
const genusSpecies = new Map();
if (!STATES_ONLY) {
  const gsat = await getJSON(`${API}/plantsDownload/GetGSATStateList`);
  for (const { State } of gsat ?? []) {
    const rows = await getJSON(`${API}/plantsDownload/GetGSATByState?state=${encodeURIComponent(State)}`);
    for (const r of rows ?? []) {
      const genus = String(r.ScientificName || "").split(" ")[0].toLowerCase();
      if (!genus || !r.Symbol) continue;
      if (!genusSpecies.has(genus)) genusSpecies.set(genus, new Map());
      genusSpecies.get(genus).set(r.Symbol, r.ScientificName);
    }
  }
}

// --states-only: refresh the ranges and nothing else. Every other field comes
// from the curated file as usual; `images` is carried over from the current
// output untouched, so a range refresh can never repoint a photo at a file that
// was not downloaded.
if (STATES_ONLY) {
  const prior = JSON.parse(readFileSync(OUT_JSON, "utf8"));
  const imagesBySymbol = new Map(prior.plants.map((q) => [q.symbol, q.images ?? []]));
  for (const p of plants) {
    p.states = await statesFor(p);
    p.images = imagesBySymbol.get(p.symbol) ?? [];
    console.log(`  ${p.symbol.padEnd(6)} ${p.common.padEnd(28)} ${String(p.states.length).padStart(2)} states`);
  }
}

// ---- 2. Profile + public-domain images per curated plant -------------------
if (WANT_IMAGES && !existsSync(OUT_IMG)) mkdirSync(OUT_IMG, { recursive: true });

let pdCount = 0, skippedCopyright = 0, commonsCount = 0, skippedShareAlike = 0, skippedNotPhoto = 0;
/** Symbols already queried, so a genus fallback never re-counts the same
 *  rejected images or re-fetches a profile it has seen. */
const seenSymbols = new Set();

/**
 * Freely-licensed photographs from Wikimedia Commons for one category.
 *
 * Strict on purpose: only Public Domain, CC0 and "No restrictions" survive. Most
 * of Commons is CC BY-SA — perfectly free to look at, but share-alike, which is
 * not something to bury inside a distributed binary without thought.
 */
async function commonsImages(category, want) {
  const q = new URLSearchParams({
    action: "query", generator: "categorymembers",
    gcmtitle: `Category:${category}`, gcmtype: "file", gcmlimit: "60",
    prop: "imageinfo", iiprop: "url|extmetadata|mime", iiurlwidth: "560", format: "json",
  });
  const d = await getJSON(`${COMMONS}?${q}`);
  const pages = Object.values(d?.query?.pages ?? {});
  const out = [];
  for (const p of pages) {
    const ii = p.imageinfo?.[0];
    if (!ii) continue;
    const em = ii.extmetadata ?? {};
    const licence = em.LicenseShortName?.value ?? "";
    if (!FREE_LICENCES.test(licence)) { skippedShareAlike++; continue; }
    // Photographs only, and JPEG only — the PNGs in these categories are almost
    // all scanned plates, and an 800 KB engraving is the worst of both worlds.
    if (NOT_A_PHOTOGRAPH.test(p.title)) { skippedNotPhoto++; continue; }
    if (ii.mime !== "image/jpeg") { skippedNotPhoto++; continue; }
    // Strip the HTML Commons puts in the artist field.
    const artist = String(em.Artist?.value ?? "")
      .replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
    out.push({
      url: ii.thumburl || ii.url,
      credit: `${artist || "Unknown"} (${licence})`,
      file: p.title.replace(/^File:/, ""),
    });
    if (out.length >= want) break;
  }
  return out;
}

for (const p of STATES_ONLY ? [] : plants) {
  // Genus entries carry a genus in `scientific` ("Zigadenus / Toxicoscordion
  // spp."); take every genus named before the slash.
  const genera = String(p.scientific)
    .split("/")
    .map((s) => s.trim().split(" ")[0].toLowerCase())
    .filter(Boolean);

  p.states = await statesFor(p);

  p.images = [];

  /** Public-domain images for one USDA symbol, or [] if none. */
  async function pdFor(symbol) {
    if (seenSymbols.has(symbol)) return [];
    seenSymbols.add(symbol);
    const prof = await getJSON(`${API}/PlantProfile?symbol=${encodeURIComponent(symbol)}`);
    if (!prof?.Id) return [];
    const all = (await getJSON(`${API}/PlantImages?plantId=${prof.Id}`)) ?? [];
    const pd = all.filter((i) => i.Copyright === false);
    skippedCopyright += all.length - pd.length;
    return pd;
  }

  let pd = await pdFor(p.symbol);
  let via = "";

  // A genus entry (or a species whose own profile has only copyrighted photos)
  // borrows from a species in the same genus. Death camas, monkshood, baneberry,
  // foxglove and poison ivy all had no picture until this existed — and those
  // are exactly the ones a picture matters most for.
  if (!pd.length) {
    for (const g of genera) {
      for (const [sym, sci] of [...(genusSpecies.get(g) ?? new Map())].slice(0, 14)) {
        if (sym === p.symbol) continue;
        const alt = await pdFor(sym);
        if (alt.length) {
          pd = alt;
          via = sci.split(" ").slice(0, 2).join(" ");
          break;
        }
      }
      if (pd.length) break;
    }
  }

  // Wikimedia fallback for what USDA cannot supply at all.
  if (!pd.length && Array.isArray(p.commons)) {
    for (const cat of p.commons) {
      const got = await commonsImages(cat, 3 - p.images.length);
      for (const g of got) {
        const name = `${p.symbol.toLowerCase()}_${g.file.replace(/[^A-Za-z0-9._-]/g, "_")}`;
        if (WANT_IMAGES) {
          const dest = join(OUT_IMG, name);
          if (!existsSync(dest)) {
            try {
              const r = await fetch(g.url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(90_000) });
              if (!r.ok) continue;
              writeFileSync(dest, Buffer.from(await r.arrayBuffer()));
            } catch { continue; }
          }
        }
        p.images.push({ path: name, credit: `${g.credit} · Wikimedia Commons` });
        commonsCount++;
      }
      if (p.images.length >= 3) break;
    }
    if (p.images.length) {
      console.log(`  ${p.symbol.padEnd(6)} ${p.common.padEnd(28)} ` +
                  `${String(p.states.length).padStart(2)} states, ${p.images.length} photos (Wikimedia, free licence)`);
      continue;
    }
  }

  for (const i of pd.slice(0, 3)) {
    const src = i.StandardSizeImageLibraryPath || i.LargeSizeImageLibraryPath;
    if (!src) continue;
    const name = `${p.symbol.toLowerCase()}_${src.split("/").pop()}`;
    if (WANT_IMAGES) {
      const dest = join(OUT_IMG, name);
      if (!existsSync(dest)) {
        try {
          const r = await fetch(IMG_HOST + src, { signal: AbortSignal.timeout(90_000) });
          if (!r.ok) continue;
          writeFileSync(dest, Buffer.from(await r.arrayBuffer()));
        } catch {
          continue;
        }
      }
    }
    p.images.push({
      path: name,
      credit: i.CommonName || "USDA NRCS PLANTS Database",
      // Honest about it when the photo is of a relative rather than this exact
      // entry — a picture of the wrong species is worse than none if unlabelled.
      ...(via ? { of: via } : {}),
    });
    pdCount++;
  }
  console.log(`  ${p.symbol.padEnd(6)} ${p.common.padEnd(28)} ` +
              `${String(p.states.length).padStart(2)} states, ${p.images.length} photos` +
              `${via ? ` (via ${via})` : pd.length ? "" : " — none public domain"}`);
}

// ---- 3. Write ---------------------------------------------------------------
delete curated._readme;
// `commons` tells THIS tool where to look; the app has no use for it.
for (const p of plants) delete p.commons;
writeFileSync(
  OUT_JSON,
  JSON.stringify(
    {
      _source:
        "Curated in tools/plants-curated.json; distribution and photographs from the " +
        "USDA NRCS PLANTS Database (public domain). Generated by tools/fetch_plants.mjs — do not hand-edit.",
      distributionStates: [...covered].sort(),
      plants,
    },
    null,
    1
  )
);

console.log(`\nwrote ${OUT_JSON}`);
console.log(`  distribution covers ${covered.length} states: ${covered.join(" ")}`);
if (STATES_ONLY) {
  console.log("  images carried over unchanged (--states-only)");
} else {
  console.log(`  ${pdCount} USDA public-domain images kept, ${skippedCopyright} copyrighted skipped`);
  console.log(`  ${commonsCount} Wikimedia free-licence images kept, ${skippedShareAlike} share-alike/restricted skipped`);
  console.log(`  ${skippedNotPhoto} Wikimedia files skipped as not photographs (stamps, plates, diagrams)`);
}
if (!WANT_IMAGES && !STATES_ONLY) console.log("  (re-run with --images to download the photos)");

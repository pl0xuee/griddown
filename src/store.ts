import { invoke } from "@tauri-apps/api/core";
import { isPlan, type Plan } from "./plan";
import { isKit, type Kit } from "./kit";
import { isComms, isPerson, type CommsPlan, type Person } from "./roster";
import { isId, isLatLng, isNum, isOptStr, isStr, isTime } from "./valid";

// Durable storage for the user's own data — waypoints, recorded tracks, and the
// bug-out plans made before any of this was needed.
//
// These are the only things in the app that can't be regenerated: a map pack can
// be re-downloaded, a pin you dropped in the field can't. They used to live in
// localStorage, which in a Tauri app is a webview cache directory that a
// reinstall or webview update can silently wipe. They now live in marks.json in
// the app data dir, written atomically on the Rust side.
//
// localStorage is still the fallback when there's no Tauri backend (plain
// `vite dev` in a browser), and is read once to migrate existing data over.

export interface Waypoint {
  id: string;
  name: string;
  lat: number;
  lng: number;
  note?: string;
  t: number;
}
export type Pt = [number, number, number?]; // lng, lat, ele?
export interface Track {
  id: string;
  name: string;
  pts: Pt[];
  t: number;
}
export interface Marks {
  waypoints: Waypoint[];
  tracks: Track[];
  /** Bug-out plans — routes frozen while there was still data. See plan.ts. */
  plans: Plan[];
  /** Kit checklists, with what you have and when it lapses. See kit.ts. */
  kits: Kit[];
  /** Who is in the group, and their medical facts. See roster.ts. */
  roster: Person[];
  /** How you raise each other when the phones stop. Null until written. */
  comms: CommsPlan | null;
}

const WP_KEY = "griddown_waypoints";
const TR_KEY = "griddown_tracks";
const PLAN_KEY = "griddown_plans";
const KIT_KEY = "griddown_kits";
const ROSTER_KEY = "griddown_roster";
const COMMS_KEY = "griddown_comms";

const empty = (): Marks => ({
  waypoints: [],
  tracks: [],
  plans: [],
  kits: [],
  roster: [],
  comms: null,
});

/** Does this hold any user data at all? Only used to decide whether a stored
 *  file is genuinely empty — see the migration in loadMarks, which must not
 *  mistake "plans but no pins" for "nothing here". */
function isEmpty(m: Marks): boolean {
  return (
    !m.waypoints.length &&
    !m.tracks.length &&
    !m.plans.length &&
    !m.kits.length &&
    !m.roster.length &&
    !m.comms
  );
}

function hasTauri(): boolean {
  return typeof (window as any).__TAURI_INTERNALS__ !== "undefined";
}

function readLocalStorage(): Marks {
  const parse = <T>(key: string): T[] => {
    try {
      const v = JSON.parse(localStorage.getItem(key) || "[]");
      return Array.isArray(v) ? v : [];
    } catch {
      return [];
    }
  };
  let comms: CommsPlan | null = null;
  try {
    const raw = localStorage.getItem(COMMS_KEY);
    const v = raw ? JSON.parse(raw) : null;
    comms = isComms(v) ? v : null;
  } catch {
    comms = null;
  }
  return {
    waypoints: parse<Waypoint>(WP_KEY),
    tracks: parse<Track>(TR_KEY),
    plans: parse<Plan>(PLAN_KEY),
    kits: parse<Kit>(KIT_KEY),
    roster: parse<Person>(ROSTER_KEY),
    comms,
  };
}

// The mirror is a second copy, not the store (except under plain `vite dev`,
// where there is no file). Each key is written on its own so one that does not
// fit cannot leave the ones after it stale — they used to be written in a
// single try, waypoints first, so a full quota froze the plan, kit and roster
// mirrors at whatever they last held.
//
// Tracks are written last and, under Tauri, not at all once they are large.
// They are by far the biggest slice, WebKit gives an origin about 5 MB, and the
// same origin also holds the in-progress recording stash and the backup stamp
// — a mirror that fills the quota silently breaks crash recovery for the walk
// you are on. A stale tracks key is removed rather than left behind, because
// the migration in loadMarks would adopt it and resurrect deleted tracks.
const MIRROR_TRACKS_MAX = 1_000_000; // characters of JSON

function writeLocalStorage(m: Marks) {
  const put = (key: string, value: unknown) => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* quota or disabled storage — the file is the real store anyway */
    }
  };
  put(WP_KEY, m.waypoints);
  put(PLAN_KEY, m.plans);
  put(KIT_KEY, m.kits);
  put(ROSTER_KEY, m.roster);
  put(COMMS_KEY, m.comms);
  if (hasTauri() && JSON.stringify(m.tracks).length > MIRROR_TRACKS_MAX) {
    try {
      localStorage.removeItem(TR_KEY);
    } catch {
      /* nothing to free */
    }
  } else {
    put(TR_KEY, m.tracks);
  }
}

/** Coerce anything we read back into a well-formed Marks. */
export function normalize(v: any): Marks {
  const m = empty();
  if (v && typeof v === "object") {
    if (Array.isArray(v.waypoints)) m.waypoints = v.waypoints.map(repairTimes).filter(isWaypoint);
    if (Array.isArray(v.tracks)) m.tracks = v.tracks.map(repairTrack).filter(isTrack);
    if (Array.isArray(v.plans)) m.plans = v.plans.filter(isPlan);
    if (Array.isArray(v.kits)) m.kits = v.kits.filter(isKit);
    if (Array.isArray(v.roster)) m.roster = v.roster.filter(isPerson);
    // All or nothing. Half a comms plan is worse than none: it looks filled in,
    // so nobody fills it in.
    if (isComms(v.comms)) m.comms = v.comms;
  }
  return m;
}

// Ids are generated by us (rid()), but they also arrive from restored backups
// and GPX imports, which are attacker-supplied files. ID_RE and the rest of the
// shared guards live in valid.ts, because plans, kits and the roster all read
// back out of this same file and needed the same rules.
//
// Types are checked as well as ids. A restored backup is a file someone else
// may have written, and the renderers assume these are strings and numbers —
// a numeric `name` reaches `.replace()` and throws, which takes out the Marks
// panel entirely, and a malformed `pts` produces NaN coordinates that make
// fitBounds throw. Rejecting the entry is better than a panel that won't open.
// The bar is not "does it parse". It is "can every renderer downstream draw
// it" — because a value that gets through here and then throws does not fail
// once, it takes a panel out for good.
//
// Two holes were open for exactly that long:
//
//   `name` was optional, and waypoints.ts escapes names with s.replace(), which
//   throws on undefined *inside renderList* — so one nameless pin in a restored
//   backup meant the Marks panel never opened again, in that session or any
//   after it, and GPX export was dead too.
//
//   Coordinates were only checked for finiteness, so lat: 200 was accepted.
//   maplibregl.LngLat throws above 90, which kills refreshMarkers and takes the
//   whole waypoints module down at startup.
//
// Both are what isStr and isLatLng in valid.ts exist for; gpx.ts was already
// range-checking its input, so the importer was stricter than the restorer.
//
// And a third: `t` and the elevation were never checked. GPX export calls
// `new Date(t).toISOString()`, which throws RangeError past ±8.64e15, so one
// such pin killed Export for good; and a string elevation went into `<ele>`
// unescaped, which let a backup write arbitrary markup into an exported GPX.
// A missing `t` is still accepted: nothing downstream needs it, and a pin from
// a file that never had one is still a pin worth keeping.
// A timestamp Date cannot format, or an elevation that is not a number, is
// dropped from the entry rather than costing the entry. Both are optional and
// both only feed the GPX export; rejecting the whole thing would delete a pin,
// or a day's walking over one bad point, from disk on the next save — normalize
// runs on every load. The guards below then see a well-formed entry.
function repairTimes<T>(e: T): T {
  const x = e as any;
  if (x && typeof x === "object" && x.t != null && !isTime(x.t)) {
    const { t: _bad, ...rest } = x;
    return rest as T;
  }
  return e;
}
function repairTrack(t: any): any {
  const r = repairTimes(t);
  if (!r || typeof r !== "object" || !Array.isArray(r.pts)) return r;
  return {
    ...r,
    pts: r.pts.map((p: any) =>
      Array.isArray(p) && p.length > 2 && p[2] != null && !isNum(p[2]) ? [p[0], p[1]] : p
    ),
  };
}

function isWaypoint(w: any): w is Waypoint {
  return (
    w && isId(w.id) &&
    isStr(w.name) &&
    isLatLng(w.lat, w.lng) &&
    isOptStr(w.note) &&
    (w.t == null || isTime(w.t))
  );
}
function isTrack(t: any): t is Track {
  return (
    t && isId(t.id) &&
    isStr(t.name) &&
    (t.t == null || isTime(t.t)) &&
    Array.isArray(t.pts) &&
    t.pts.every(
      (p: any) =>
        Array.isArray(p) && isLatLng(p[1], p[0]) && (p[2] == null || isNum(p[2]))
    )
  );
}

// Set when the stored marks could not be read or parsed. While true we must
// never write: "I couldn't read your marks" and "you have no marks" are the
// same value in memory, and saving that emptiness destroys the real file.
//
// It stays set until a restore (replaceMarks) or a restart. A later read that
// happens to succeed — Readiness, Search and Get there all re-read — says
// nothing about the modules that loaded during the failure: they are still
// holding empty slices, and the first save from any of them would write that
// emptiness over the real file. Clearing the flag on the next good read used
// to do exactly that.
let readFailed = false;

// Has a read ever succeeded? After one, `current` is the truth — every write
// goes through it — so a later read that fails can hand that back instead of
// "unknown", and need not lock the user out of saving for the whole session.
let loaded = false;

// Bumped by every write. A read that was already in flight when a write began
// returns the file as it was before that write; adopting it would put older
// data back into `current`, and the next save from any panel would then write
// it to disk — a kit tick undone by dropping a pin.
let writeGen = 0;

// The last Marks successfully read or written — the shared in-memory truth.
//
// One file, several owners: the Marks panel owns waypoints and tracks, the Plan
// panel owns plans. Each knows only its own slice, so any of them writing a
// whole Marks erases the others' work. That is not hypothetical — the first
// version of this did exactly that, and every pin you dropped silently deleted
// your bug-out plan. Modules write through updateMarks and never touch the
// other slices.
let current: Marks = empty();

/** The marks as last read or written. */
export function currentMarks(): Marks {
  return current;
}

/** Did the last load fail? Callers should not present an empty list as fact. */
export function marksUnreadable(): boolean {
  return readFailed;
}

export async function loadMarks(): Promise<Marks> {
  if (!hasTauri()) return (current = readLocalStorage());

  const gen = writeGen;
  let fromFile = empty();
  try {
    const raw = await invoke<string>("read_marks");
    if (raw.trim()) fromFile = normalize(JSON.parse(raw));
  } catch (e) {
    // Either the backend refused (a real IO error, not a missing file) or the
    // JSON is corrupt. Both mean "unknown", not "empty" — unless we already
    // hold the truth from an earlier read, in which case that is the answer.
    console.error("[griddown] marks unreadable", e);
    if (loaded && !readFailed) return current;
    // A write landed while this read was in flight — a restore, most likely,
    // since nothing else may write after a failure. What is in memory is that
    // write, so it is the answer; re-arming the failure here would block every
    // save after a restore that had just succeeded.
    if (gen !== writeGen) return current;
    readFailed = true;
    return empty();
  }
  // Someone saved while this read was in flight: what we read is older than
  // what we hold.
  if (gen !== writeGen) return current;
  if (readFailed) {
    // Readable now, but see readFailed: some module may still be holding the
    // empty result of the failed read, so writes stay blocked. Read-only
    // callers can still have the real data.
    return fromFile;
  }
  loaded = true;

  // One-time migration: if the file is empty but localStorage still holds the
  // old data, adopt it and write it through to the durable store.
  //
  // `isEmpty` covers plans too, and must: someone whose only data is a saved
  // plan has a file that is not empty, and adopting localStorage over it would
  // save a Marks with `plans: []` straight on top of the plan.
  if (isEmpty(fromFile)) {
    const legacy = readLocalStorage();
    if (!isEmpty(legacy)) {
      await saveMarks(legacy);
      return legacy;
    }
  }
  return (current = fromFile);
}

/**
 * Save a patch over whatever else is stored.
 *
 * The only write path modules should use. Passing `{ waypoints }` keeps the
 * plans exactly as they were, and vice versa — see `current` above for why that
 * matters.
 */
export async function updateMarks(patch: Partial<Marks>): Promise<void> {
  await saveMarks({ ...current, ...patch });
}

/**
 * Replace everything — a restore.
 *
 * The one write allowed after a failed read, because it is what the failure
 * message tells the user to do, and it does not depend on anything a module
 * read during the failure. If the write itself fails nothing has changed: the
 * failure state and the in-memory marks go back to what they were, so the
 * caller can leave the screen as it was.
 */
export async function replaceMarks(m: Marks): Promise<void> {
  const prev = current;
  // The failure stays armed for everyone else until this write has landed.
  // Clearing it first opened the gate to any module still holding the empty
  // slices from the failed read — a Kit tick or a pin saved while the restore
  // was in flight wrote `{ ...restored, waypoints: [] }` over the restore.
  try {
    await writeMarks(m);
  } catch (e) {
    current = prev;
    throw e;
  }
  readFailed = false;
  loaded = true;
}

export async function saveMarks(m: Marks): Promise<void> {
  // Refuse to write over marks we failed to read. Otherwise the first UI action
  // after a failed load persists an empty set on top of the user's real data —
  // and the .bak gets overwritten with it on the write after that.
  if (readFailed) {
    throw new Error(
      "Not saving: your existing marks couldn't be read, and saving now would overwrite them. Restart the app; if it persists, restore from a backup."
    );
  }
  await writeMarks(m);
}

/** The write itself, without the failed-read guard. saveMarks and replaceMarks only. */
async function writeMarks(m: Marks): Promise<void> {
  writeGen++;
  // Mirror to localStorage too: harmless, and it keeps a second copy around on
  // the off chance the app data dir is lost.
  writeLocalStorage(m);
  current = m;
  if (!hasTauri()) return;
  try {
    await invoke("write_marks", { json: JSON.stringify(m) });
  } catch (e) {
    console.error("Failed to save marks", e);
    throw e;
  }
}

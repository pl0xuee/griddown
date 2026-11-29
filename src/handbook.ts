// Offline survival handbook: a curated quick-reference cheat sheet, plus the full
// public-domain U.S. Army Survival Manual (FM 3-05.70), bundled and searchable.

import { esc } from "./esc";

interface Section {
  title: string;
  items: string[]; // pre-formatted HTML (authored here, safe to inject)
}

const QUICK: Section[] = [
  {
    title: "Priorities — the Rule of 3s",
    items: [
      "Roughly: 3 minutes without <b>air</b>, 3 hours without <b>shelter</b> in harsh weather, 3 days without <b>water</b>, 3 weeks without <b>food</b>.",
      "Act in that order. Exposure kills faster than hunger — sort shelter and warmth before food.",
      "<b>STOP</b>: Stop, Think, Observe, Plan. Don't move in a panic.",
      "If lost, usually <b>stay put</b> — you're easier to find and you conserve energy.",
    ],
  },
  {
    title: "Water — find & make it safe",
    items: [
      "Find it: flowing streams, springs, rain, dew, snow (melt it first).",
      "Prefer clear, moving water. Avoid stagnant water or water near dead animals.",
      "<b>Boil</b> to purify: a rolling boil for 1 minute (3 minutes above ~2,000 m / 6,500 ft).",
      "No fire? Filter, then chemical treatment. Unscented bleach: <b>2 drops per litre</b> at either 5–6% or 8.25% (per gallon: 8 drops at 6%, 6 at 8.25%). Wait 30 minutes, double it if the water is cold or cloudy.",
      "Chlorine does not kill <b>cryptosporidium</b>. Boiling and a filter rated for cysts do. If the water came off farm or beaver ground, boil it or use chlorine dioxide and give it 4 hours.",
      "Drink when thirsty; dark urine means drink more.",
    ],
  },
  {
    title: "Shelter & staying warm",
    items: [
      "Get <b>off the ground</b> — insulate underneath; the ground steals heat fast.",
      "Stay <b>dry</b> and block <b>wind</b>. Wet + wind is the fastest path to hypothermia.",
      "Keep it small — a shelter just bigger than your body traps heat.",
      "Avoid gullies (cold air, flash floods) and lone tall trees (lightning).",
    ],
  },
  {
    title: "Signal for rescue",
    items: [
      "<b>Three</b> of anything = distress: 3 fires in a triangle, 3 whistle blasts, 3 shouts.",
      "Ground signals in a clearing: a large <b>V</b> = need assistance, <b>X</b> = need medical help.",
      "A mirror or shiny surface can flash for miles. A whistle carries far and saves your voice.",
      "Smoke by day (add green leaves), flame by night.",
    ],
  },
  {
    title: "First aid — the big ones",
    items: [
      "<b>Severe bleeding</b>: press hard on the wound. For a limb that won't stop, apply a tourniquet 5–8 cm above it — never over a joint — tighten until bleeding stops, note the time. If it still bleeds, put a second tourniquet immediately above the first. Once on, it stays on.",
      "<b>Choking</b>, adult or child: five sharp back blows between the shoulder blades, then five abdominal thrusts, and keep alternating. If they go unconscious, start CPR.",
      "<b>Not breathing</b>: 30 chest compressions, centre of the chest, 5–6 cm deep, about twice a second. Two breaths if you know how; if not, keep pressing and don't stop.",
      "<b>Hypothermia</b>: get dry, insulate from the ground, add layers, share body heat, warm sweet drinks if fully alert. <b>Handle them gently</b> — rough movement can stop a cold heart. No rubbing the limbs, no alcohol.",
      "<b>Heat illness</b>: shade, cool with water, sip fluids. The emergency sign is <b>confusion or collapse in someone hot</b> — sweating or dry skin tells you nothing either way. Cool them hard and fast, in water if you have it, before you move them.",
      "Clean wounds with clean water; cover them; watch for spreading redness.",
    ],
  },
  {
    title: "Navigate without GPS",
    items: [
      "Sun rises in the <b>east</b>, sets in the <b>west</b>; at solar noon it's due south anywhere north of the tropics. Clock noon isn't solar noon — summer time and the width of a time zone can shift it over an hour.",
      "At night, find <b>Polaris</b> (North Star) off the Big Dipper's pointer stars — it marks true north.",
      "Pick a distant landmark on your bearing, walk to it, repeat — you'll drift less.",
      "Rivers generally lead downhill toward people.",
    ],
  },
];

interface Chapter {
  n: number;
  title: string;
  text: string;
}
let manual: { source: string; chapters: Chapter[] } | null = null;

/**
 * The guides — what the field manual isn't.
 *
 * FM 3-05.70 is a reference: it answers "how do I purify water" superbly and
 * "it is day three and the taps are off, what do I do now" not at all. The
 * playbooks are that missing half, in order; the domain guides cover the ground
 * a military survival manual has no reason to cover — sanitation at household
 * scale, food preservation, growing, dentistry, keeping people sane.
 *
 * Same plain-text shape as the manual (a line is a paragraph, or a bullet
 * starting "• "), so both render through chapterBodyHtml.
 */
interface Guide {
  slug: string;
  title: string;
  kind: "playbook" | "domain";
  summary?: string;
  text: string;
}
let guides: Guide[] = [];

// Assigned by initHandbook; lets other panels open the handbook to a topic.
let opener: ((q?: string) => void) | null = null;

/** Open the survival handbook, optionally filtered to a search term (e.g.
 *  "food procurement" to land on fishing and trapping). No-op until the
 *  handbook has initialised. */
export function openHandbook(query?: string) {
  opener?.(query);
}

/** The quick-reference items are authored HTML; match on their text, not their
 *  markup, so "minutes without air" spans an inline <b> and "b" finds nothing. */
function textOf(html: string): string {
  return html.replace(/<[^>]*>/g, "");
}

// British and American spellings of words people actually search a survival
// handbook for. Both the query and the text are folded the same way, so either
// spelling finds either: "diarrhoea" finds the manual's "diarrhea".
const SPELLINGS: [RegExp, string][] = [
  [/diarrhoea/g, "diarrhea"],
  [/oedema/g, "edema"],
  [/haem/g, "hem"],
  [/anaem/g, "anem"],
  [/faec/g, "fec"],
  [/oesoph/g, "esoph"],
  [/paediatr/g, "pediatr"],
  [/mould/g, "mold"],
  [/colour/g, "color"],
  [/litre/g, "liter"],
  [/metre/g, "meter"],
  [/centre/g, "center"],
  [/fibre/g, "fiber"],
  [/sulph/g, "sulf"],
  [/tyre/g, "tire"],
  [/axe\b/g, "ax"],
  [/defence/g, "defense"],
  [/paralys/g, "paralyz"],
  // Specific -ise words only: a generic "-ise" rule folded a query of "rise"
  // to "rize", which no longer matched "risen".
  [/(organ|recogn|steril|sanit|immobil|minim|stabil|real|apolog)is/g, "$1iz"],
];

const folded = new Map<string, string>();
/** Lower-case, accents stripped ("piñon" → "pinon"), spellings unified. */
export function foldForSearch(s: string): string {
  const hit = folded.get(s);
  if (hit !== undefined) return hit;
  let f = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  for (const [re, to] of SPELLINGS) f = f.replace(re, to);
  // Chapter and guide bodies are fixed; cache them so a keystroke doesn't
  // re-fold a megabyte. Queries change every keystroke — don't keep those.
  if (s.length > 200) folded.set(s, f);
  return f;
}

/**
 * Render one body of plain text — a manual chapter or a guide.
 *
 * Three line forms, and only three: "• " is a bullet, "§ " is a heading (see
 * tools/build_guides.mjs), anything else is a paragraph. The field manual only
 * ever produces the first and last; the guides produce all three, and without
 * the heading form a 700-word guide arrives as an undifferentiated wall.
 */
function chapterBodyHtml(text: string): string {
  // A heading that starts with ⚠ marks a passage of the 2002 manual that current
  // guidance overturns (kerosene for worms, cutting a snakebite), and the
  // paragraph under it says what to do instead. Set as an ordinary heading it
  // read as one more section title in a chapter of them; the pair is drawn as
  // one callout so the correction is seen before the passage it corrects.
  let warnNext = false;
  return text
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => {
      const warnBody = warnNext;
      warnNext = false;
      if (l.startsWith("• ")) return `<div class="hb-bullet">• ${esc(l.slice(2))}</div>`;
      if (l.startsWith("§ ⚠")) {
        warnNext = true;
        return `<div class="hb-head hb-warn-head">${esc(l.slice(2))}</div>`;
      }
      if (l.startsWith("§ ")) return `<div class="hb-head">${esc(l.slice(2))}</div>`;
      return warnBody ? `<p class="hb-warn-body">${esc(l)}</p>` : `<p>${esc(l)}</p>`;
    })
    .join("");
}

export async function initHandbook() {
  const content = document.getElementById("handbook-content");
  const panel = document.getElementById("handbook-panel");
  const search = document.getElementById("handbook-search") as HTMLInputElement | null;

  function render() {
    if (!content) return;
    const raw = (search?.value || "").trim();
    const q = foldForSearch(raw);
    const rawLower = raw.toLowerCase();
    // Folded OR literal: a half-typed word ("colou", "diarrhoe") doesn't fold
    // yet, and must still find what it found before folding existed.
    const has = (text: string) =>
      foldForSearch(text).includes(q) || text.toLowerCase().includes(rawLower);

    // Quick reference cards
    const quick = QUICK.map((sec) => {
      const matchTitle = has(sec.title);
      const items = q
        ? sec.items.filter((i) => has(textOf(i)) || matchTitle)
        : sec.items;
      if (items.length === 0) return "";
      return `<div class="hb-section ${q ? "" : "collapsed"}">
          <div class="hb-title">${sec.title}<span class="hb-icon">▾</span></div>
          <div class="hb-body"><ul>${items.map((i) => `<li>${i}</li>`).join("")}</ul></div>
        </div>`;
    }).join("");

    // The guides. Bodies render lazily on expand, like the manual's, because
    // twenty of them at once is a lot of DOM to build for a panel that opens
    // on a phone.
    const guideHtml = (kind: Guide["kind"]) =>
      guides
        .filter((g) => g.kind === kind)
        .filter(
          (g) =>
            !q ||
            has(g.title) ||
            has(g.summary || "") ||
            has(g.text)
        )
        .map((g) => {
          const open = q ? "" : "collapsed";
          const body = q ? chapterBodyHtml(g.text) : "";
          // The summary shows while collapsed: twenty-one titles alone is a
          // list you have to open one by one to navigate.
          return `<div class="hb-section ${open}" data-guide="${esc(g.slug)}">
              <div class="hb-title">${esc(g.title)}<span class="hb-icon">▾</span></div>
              ${g.summary ? `<div class="hb-summary">${esc(g.summary)}</div>` : ""}
              <div class="hb-body">${body}</div>
            </div>`;
        })
        .join("");
    const playbooks = guideHtml("playbook");
    const domains = guideHtml("domain");

    // Full manual chapters (bodies rendered lazily on expand)
    const chaps = (manual?.chapters || [])
      .filter((c) => !q || has(c.title) || has(c.text))
      .map((c) => {
        const open = q ? "" : "collapsed";
        const body = q ? chapterBodyHtml(c.text) : "";
        return `<div class="hb-section ${open}" data-chapter="${c.n}">
            <div class="hb-title">${c.n}. ${esc(c.title)}<span class="hb-icon">▾</span></div>
            <div class="hb-body">${body}</div>
          </div>`;
      })
      .join("");

    content.innerHTML =
      `<div class="hb-group">Quick reference</div>${quick}` +
      // Playbooks sit above the manual deliberately: they are the thing you
      // want when you don't yet know what to look up.
      (playbooks ? `<div class="hb-group">Playbooks — what to do, in order</div>${playbooks}` : "") +
      (domains ? `<div class="hb-group">Guides</div>${domains}` : "") +
      (manual
        ? `<div class="hb-group">Field manual — FM 3-05.70 <span class="hb-src">public domain</span></div><div class="hb-manual-note">&#9888;&#65038; A 2002 U.S. Army manual, reproduced as written. Some of its medical and food advice is outdated — warnings mark what we know of. Check with a professional before relying on it.</div>${chaps || `<div class="hb-empty">No chapters match "${esc(raw)}".</div>`}`
        : "");

    content.querySelectorAll<HTMLElement>(".hb-title").forEach((t) => {
      t.addEventListener("click", () => {
        const sec = t.parentElement as HTMLElement;
        sec.classList.toggle("collapsed");
        // Lazy-render manual chapter body on first open
        const chapId = sec.getAttribute("data-chapter");
        const bodyEl = sec.querySelector<HTMLElement>(".hb-body");
        if (chapId && bodyEl && !bodyEl.innerHTML) {
          const ch = manual?.chapters.find((c) => String(c.n) === chapId);
          if (ch) bodyEl.innerHTML = chapterBodyHtml(ch.text);
        }
        const guideId = sec.getAttribute("data-guide");
        if (guideId && bodyEl && !bodyEl.innerHTML) {
          const g = guides.find((x) => x.slug === guideId);
          if (g) bodyEl.innerHTML = chapterBodyHtml(g.text);
        }
      });
    });
  }

  // Let other features open the handbook straight to a topic (the Fishing
  // panel links here for how to catch and cook the catch). Setting the search
  // box filters to the matching chapters and renders their bodies expanded,
  // reusing the same path a typed search takes.
  opener = (q?: string) => {
    panel?.classList.remove("hidden");
    if (q != null && search) {
      search.value = q;
      render();
    }
  };

  // Bind open/close + search and show the quick cards immediately, so the
  // button always responds even before the (larger) field manual loads.
  document.getElementById("handbook-open")?.addEventListener("click", () => {
    panel?.classList.remove("hidden");
  });
  document.getElementById("handbook-close")?.addEventListener("click", () => {
    panel?.classList.add("hidden");
  });
  search?.addEventListener("input", render);
  render();

  // The guides are small and are the most useful thing here, so they load
  // first and independently — a failure to fetch the 750 KB manual must not
  // take them with it.
  try {
    const g = await (await fetch(`${location.origin}/guides.json`)).json();
    guides = Array.isArray(g?.guides) ? g.guides : [];
  } catch {
    guides = [];
  }
  render();

  // Load the full public-domain field manual, then re-render to include it.
  try {
    manual = await (await fetch(`${location.origin}/handbook.json`)).json();
  } catch {
    manual = null;
  }
  render();
}

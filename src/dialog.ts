/**
 * Asking the user a question, in the app rather than through the platform.
 *
 * The browser globals are not an option here. Tauri shims `window.confirm` onto
 * an IPC command, and shims it as an *async* function — so `if (!confirm(...))`
 * tests a Promise, which is always truthy, and the guard silently never fires.
 * That shipped, and it meant deleting a pack and restoring a backup over every
 * pin and track both went ahead without asking. `window.prompt` is worse: it is
 * not shimmed at all and WKWebView implements no text-input panel, so on iOS it
 * returns null immediately and the feature just does nothing.
 *
 * So both questions are asked with our own DOM. That removes the dependency on
 * a shim that has already broken once, looks the same on every platform, and —
 * the reason it is worth the code — can actually be tested, which neither the
 * globals nor the plugin round-trip could be.
 *
 * Both resolve rather than reject. A dialog that throws is how a floating
 * promise turns into a button that appears dead.
 */

export interface PromptOptions {
  /** Pre-filled value, e.g. the current name when renaming. */
  value?: string;
  placeholder?: string;
  okLabel?: string;
}

// Dialogs can stack — a prompt opened from a panel while another is up — and
// every one listens on `document`. Without an order, one Enter accepted all of
// them at once, and Tab walked out of the card so Space could press a button
// behind the backdrop and open a second. Only the top dialog answers keys, and
// focus stays inside it.
const stack: HTMLElement[] = [];

function isTop(overlay: HTMLElement): boolean {
  // Skip anything no longer in the document, so one torn down without being
  // answered cannot leave every later dialog deaf.
  const live = stack.filter((o) => o.isConnected);
  return live[live.length - 1] === overlay;
}

function pushDialog(overlay: HTMLElement) {
  stack.push(overlay);
}

function popDialog(overlay: HTMLElement) {
  const i = stack.indexOf(overlay);
  if (i >= 0) stack.splice(i, 1);
}

/** Keep Tab inside the card, wrapping at either end. */
function trapTab(e: KeyboardEvent, card: HTMLElement) {
  if (e.key !== "Tab") return;
  const f = Array.from(card.querySelectorAll<HTMLElement>("button, input"));
  if (!f.length) return;
  const first = f[0];
  const last = f[f.length - 1];
  const at = document.activeElement;
  if (!card.contains(at)) {
    e.preventDefault();
    first.focus();
  } else if (e.shiftKey && at === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && at === last) {
    e.preventDefault();
    first.focus();
  }
}

interface Built {
  overlay: HTMLDivElement;
  card: HTMLDivElement;
  input?: HTMLInputElement;
  ok: HTMLButtonElement;
  cancel: HTMLButtonElement;
}

function build(message: string, opts: PromptOptions | null): Built {
  const overlay = document.createElement("div");
  overlay.className = "ask";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");

  const card = document.createElement("div");
  card.className = "ask-card";

  const text = document.createElement("p");
  text.className = "ask-message";
  // textContent, not innerHTML: these messages carry file names and error text
  // from the network.
  text.textContent = message;
  card.appendChild(text);

  let input: HTMLInputElement | undefined;
  if (opts) {
    input = document.createElement("input");
    input.type = "text";
    input.className = "ask-input";
    input.value = opts.value ?? "";
    if (opts.placeholder) input.placeholder = opts.placeholder;
    overlay.setAttribute("aria-label", message);
    card.appendChild(input);
  }

  const row = document.createElement("div");
  row.className = "ask-row";
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "ask-btn";
  cancel.textContent = "Cancel";
  const ok = document.createElement("button");
  ok.type = "button";
  ok.className = "ask-btn ask-btn--go";
  ok.textContent = opts?.okLabel ?? "OK";
  // Cancel first in the DOM so it is the first tab stop: the safe choice should
  // be the one you land on, since these guard deletions and overwrites.
  row.appendChild(cancel);
  row.appendChild(ok);
  card.appendChild(row);
  overlay.appendChild(card);

  return { overlay, card, input, ok, cancel };
}

/**
 * Show `message` and resolve with what the user chose. `opts` present means ask
 * for text (resolving to the string, or null if cancelled); absent means ask
 * yes/no (resolving true/false).
 */
function ask(message: string, opts: PromptOptions | null): Promise<string | null | boolean> {
  return new Promise((resolve) => {
    const { overlay, card, input, ok, cancel } = build(message, opts);
    // Restore focus to whatever opened this, so keyboard users are not dumped
    // back at the top of the document.
    const opener = document.activeElement as HTMLElement | null;
    let done = false;

    const close = (result: string | null | boolean) => {
      if (done) return; // Enter and click can both land before removal.
      done = true;
      document.removeEventListener("keydown", onKey, true);
      popDialog(overlay);
      overlay.remove();
      opener?.focus?.();
      resolve(result);
    };

    const accept = () => close(opts ? (input?.value ?? "") : true);
    const reject = () => close(opts ? null : false);

    function onKey(e: KeyboardEvent) {
      if (!isTop(overlay)) return;
      trapTab(e, card);
      if (e.key === "Escape") {
        e.preventDefault();
        reject();
      } else if (e.key === "Enter" && document.activeElement !== cancel) {
        e.preventDefault();
        accept();
      }
    }

    ok.addEventListener("click", accept);
    cancel.addEventListener("click", reject);
    // Clicking the backdrop cancels; clicking inside the card must not.
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) reject();
    });
    document.addEventListener("keydown", onKey, true);

    pushDialog(overlay);
    document.body.appendChild(overlay);
    (input ?? ok).focus();
    input?.select();
  });
}

/** Yes/no. Resolves false if dismissed — never rejects. */
export async function confirmAction(message: string): Promise<boolean> {
  return (await ask(message, null)) as boolean;
}

export interface Choice<T> {
  label: string;
  value: T;
  /** A second, quieter line — what this option actually is. */
  detail?: string;
}

/**
 * Pick one of a handful of named things.
 *
 * This exists because the alternative was listing the options inside a text
 * prompt's message and asking the user to type the number beside the one they
 * wanted. That is a menu you have to read carefully, transcribe correctly and
 * not mis-key — on a phone, in the dark, in the one app whose whole premise is
 * that things have gone wrong. Buttons cannot be mistyped.
 *
 * Resolves null if dismissed — never rejects, like the other two.
 */
export function chooseAction<T>(message: string, choices: Choice<T>[]): Promise<T | null> {
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "ask";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", message);

    const card = document.createElement("div");
    card.className = "ask-card";

    const text = document.createElement("p");
    text.className = "ask-message";
    text.textContent = message;
    card.appendChild(text);

    const list = document.createElement("div");
    list.className = "ask-choices";

    const opener = document.activeElement as HTMLElement | null;
    let done = false;
    const close = (result: T | null) => {
      if (done) return; // a second button can land before removal
      done = true;
      document.removeEventListener("keydown", onKey, true);
      popDialog(overlay);
      overlay.remove();
      opener?.focus?.();
      resolve(result);
    };

    const buttons: HTMLButtonElement[] = [];
    for (const c of choices) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "ask-choice";
      const label = document.createElement("span");
      label.className = "ask-choice-label";
      // textContent throughout: these carry user-named plans and kits.
      label.textContent = c.label;
      b.appendChild(label);
      if (c.detail) {
        const d = document.createElement("span");
        d.className = "ask-choice-detail";
        d.textContent = c.detail;
        b.appendChild(d);
      }
      b.addEventListener("click", () => close(c.value));
      list.appendChild(b);
      buttons.push(b);
    }
    card.appendChild(list);

    const row = document.createElement("div");
    row.className = "ask-row";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "ask-btn";
    cancel.textContent = "Cancel";
    cancel.addEventListener("click", () => close(null));
    row.appendChild(cancel);
    card.appendChild(row);
    overlay.appendChild(card);

    // Cancel is last here, unlike confirm and prompt. Those guard deletions and
    // overwrites, so the safe answer should be where you land; picking from a
    // list destroys nothing, and burying the choices under their own escape
    // hatch would just cost everyone a tab.
    function onKey(e: KeyboardEvent) {
      if (!isTop(overlay)) return;
      trapTab(e, card);
      if (e.key === "Escape") {
        e.preventDefault();
        close(null);
      }
      // Enter is left alone: a browser turns it into the focused button's own
      // click, which is already the right answer.
    }

    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) close(null);
    });
    document.addEventListener("keydown", onKey, true);

    pushDialog(overlay);
    document.body.appendChild(overlay);
    (buttons[0] ?? cancel).focus();
  });
}

/** Ask for text. Resolves null if cancelled — never rejects. */
export async function promptAction(message: string, opts: PromptOptions = {}): Promise<string | null> {
  return (await ask(message, opts)) as string | null;
}

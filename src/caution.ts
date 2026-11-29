// The one-time "read this first" notices at the top of the Handbook and Plants
// panels. Each stays until its "I understand" is tapped; after that the short
// permanent warning in each panel still shows every time.

type Store = Pick<Storage, "getItem" | "setItem">;
const key = (name: string) => `griddown_caution_${name}`;

export function cautionAcknowledged(name: string, store: Store = localStorage): boolean {
  return store.getItem(key(name)) === "1";
}

export function initCautions(store: Store = localStorage) {
  document.querySelectorAll<HTMLElement>("[data-caution]").forEach((el) => {
    const name = el.dataset.caution || "";
    el.classList.toggle("hidden", cautionAcknowledged(name, store));
    el.querySelector<HTMLButtonElement>("[data-caution-ok]")?.addEventListener("click", () => {
      store.setItem(key(name), "1");
      el.classList.add("hidden");
    });
  });
}

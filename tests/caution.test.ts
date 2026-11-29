import { describe, it, expect, beforeEach } from "vitest";
import { initCautions, cautionAcknowledged } from "../src/caution";

const store = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

describe("first-open safety notices", () => {
  beforeEach(() => {
    document.body.innerHTML = `<div class="first-caution hidden" data-caution="plants">
      <button data-caution-ok="plants">I understand</button></div>`;
  });

  it("show until acknowledged, then stay gone", () => {
    const s = store();
    initCautions(s);
    const el = document.querySelector<HTMLElement>("[data-caution]")!;
    expect(el.classList.contains("hidden")).toBe(false);
    el.querySelector<HTMLButtonElement>("button")!.click();
    expect(el.classList.contains("hidden")).toBe(true);
    expect(cautionAcknowledged("plants", s)).toBe(true);
    el.classList.remove("hidden");
    initCautions(s);
    expect(el.classList.contains("hidden")).toBe(true);
  });
});

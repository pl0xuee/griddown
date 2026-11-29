import { describe, it, expect } from "vitest";
import { foldForSearch } from "../src/handbook";

describe("handbook search folding", () => {
  const finds = (query: string, text: string) => foldForSearch(text).includes(foldForSearch(query));

  it("finds the manual's American spelling from a British query, and back", () => {
    expect(finds("diarrhoea", "Diarrhea is a common, debilitating ailment")).toBe(true);
    expect(finds("litre", "carry 4 liters a day")).toBe(true);
    expect(finds("haemorrhage", "control hemorrhage first")).toBe(true);
    expect(finds("mold", "mouldy bread")).toBe(true);
    expect(finds("sterilise", "sterilize the needle")).toBe(true);
  });

  it("ignores case and accents", () => {
    expect(finds("pinon", "Piñon pine nuts")).toBe(true);
    expect(finds("PIÑON", "pinon")).toBe(true);
  });

  it("still rejects things that are not there", () => {
    expect(finds("frostbite", "Diarrhea is common")).toBe(false);
  });
});

describe("handbook search does not lose what plain matching found", () => {
  const fold = foldForSearch;
  it("leaves ordinary -ise words alone", () => {
    expect(fold("risen").includes(fold("rise"))).toBe(true);
    expect(fold("wisely").includes(fold("wise"))).toBe(true);
  });
  it("still folds the medical -ise words", () => {
    expect(fold("Immobilize the limb").includes(fold("immobilise"))).toBe(true);
    expect(fold("paralyzed").includes(fold("paralysed"))).toBe(true);
  });
});

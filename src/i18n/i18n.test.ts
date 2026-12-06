import { describe, expect, it } from "vitest";
import en from "./locales/en.json";
import itDict from "./locales/it.json";
import { DEFAULT_LOCALE, getBcp47, isSupportedLocale, SUPPORTED_LOCALES, translate } from "./index";

describe("i18n", () => {
  it("defaults to English", () => {
    expect(DEFAULT_LOCALE).toBe("en");
    expect(SUPPORTED_LOCALES.map((l) => l.code)).toEqual(["en", "it"]);
    expect(getBcp47("en")).toBe("en-US");
    expect(getBcp47("it")).toBe("it-IT");
  });

  it("keeps 100% key parity between en and it locales", () => {
    const enKeys = Object.keys(en).sort();
    const itKeys = Object.keys(itDict).sort();
    expect(itKeys).toEqual(enKeys);
  });

  it("interpolates named parameters", () => {
    expect(translate("en", "print.printCount", { count: 5 })).toBe("Print (5)");
    expect(translate("it", "print.printCount", { count: 5 })).toBe("Stampa (5)");
  });

  it("validates supported locale codes", () => {
    expect(isSupportedLocale("en")).toBe(true);
    expect(isSupportedLocale("it")).toBe(true);
    expect(isSupportedLocale("fr")).toBe(false);
    expect(isSupportedLocale(null)).toBe(false);
  });
});

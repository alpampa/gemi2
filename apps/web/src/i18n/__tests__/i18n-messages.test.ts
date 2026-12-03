import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { LOCALES, DEFAULT_LOCALE, directionFor, isLocale, resolveLocale } from "@/i18n/config";

/**
 * REGRESYON: 5 dilli sözlük elle tutuluyor. next-intl geçişinde mesaj
 * dosyalarının anahtar kümesi birbirinden kopmamalı; eksik çeviri sessizce
 * Türkçeye düşmemeli (görünür olsun diye burada kilitlenir).
 */

const messagesDir = path.join(process.cwd(), "messages");

function load(locale: string): Record<string, string> {
  return JSON.parse(readFileSync(path.join(messagesDir, `${locale}.json`), "utf8"));
}

describe("i18n mesaj dosyaları", () => {
  const tr = load("tr");
  const trKeys = Object.keys(tr).sort();

  it("70 anahtar taşır (useLanguageStore sözlüğü ile aynı)", () => {
    expect(trKeys).toHaveLength(70);
  });

  it("her dil aynı anahtar kümesine sahiptir", () => {
    for (const locale of LOCALES) {
      expect(Object.keys(load(locale)).sort(), locale).toEqual(trKeys);
    }
  });

  it("hiçbir çeviri boş değildir", () => {
    for (const locale of LOCALES) {
      const dict = load(locale);
      for (const key of trKeys) {
        expect(typeof dict[key], `${locale}.${key}`).toBe("string");
        expect(dict[key].trim().length, `${locale}.${key}`).toBeGreaterThan(0);
      }
    }
  });

  it("Arapça sağdan sola, diğerleri soldan sağa", () => {
    expect(directionFor("ar")).toBe("rtl");
    for (const locale of LOCALES.filter((l) => l !== "ar")) {
      expect(directionFor(locale)).toBe("ltr");
    }
  });

  it("bilinmeyen dil varsayılana düşer, uydurma dil kabul edilmez", () => {
    expect(DEFAULT_LOCALE).toBe("tr");
    expect(resolveLocale("xx")).toBe("tr");
    expect(resolveLocale(null)).toBe("tr");
    expect(isLocale("de")).toBe(true);
    expect(isLocale("fr")).toBe(false);
  });
});

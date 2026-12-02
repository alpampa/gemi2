import { describe, expect, it } from "vitest";
import {
  OFFICIAL_PIERS,
  UNLISTED_PIERS,
  PIER_CATALOG,
  PIER_DIRECTORY_SOURCE,
  ROUTE_ENTITIES,
  classifyEndpoint,
  getPierCatalogEntry,
  isRouteEndpoint,
  pendingCoordinatePiers,
} from "@/lib/data/pier-registry";
import { isKnownPier, normalizePierName } from "@/lib/data/piers";

describe("pier-registry — resmî iskele kataloğu", () => {
  it("resmî dizin kaynağı ve damgası tanımlıdır", () => {
    expect(PIER_DIRECTORY_SOURCE.url).toBe("https://sehirhatlari.istanbul/tr/iskeleler");
    expect(PIER_DIRECTORY_SOURCE.verifiedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("resmî dizinden 46 iskele alınmıştır", () => {
    expect(OFFICIAL_PIERS).toHaveLength(46);
    expect(OFFICIAL_PIERS).toHaveLength(PIER_DIRECTORY_SOURCE.entryCount);
  });

  it("her resmî iskele kaynak adresi ve doğrulama damgası taşır", () => {
    for (const p of OFFICIAL_PIERS) {
      expect(p.sourceUrl).toMatch(/^https:\/\/sehirhatlari\.istanbul\/tr\/iskeleler\//);
      expect(p.verifiedAt).toBe(PIER_DIRECTORY_SOURCE.verifiedAt);
      expect(p.kind).toBe("PIER");
    }
  });

  it("resmî listede olmayan kayıtlı iskeleler silinmez, işaretlenir", () => {
    expect(UNLISTED_PIERS.length).toBeGreaterThan(0);
    for (const p of UNLISTED_PIERS) {
      expect(p.isOfficialPier).toBe(false);
      expect(p.sourceUrl).toBe("");
      expect(p.note).toBeTruthy();
    }
  });

  it("katalog içinde iskele adları benzersizdir", () => {
    const names = PIER_CATALOG.map((p) => p.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it("arabalı iskele ayrı tesis olarak korunur (birleştirilmez)", () => {
    const cubuklu = getPierCatalogEntry("Çubuklu");
    const arabali = getPierCatalogEntry("Çubuklu (Arabalı)");
    expect(cubuklu?.id).toBe("cubuklu-142");
    expect(arabali?.id).toBe("cubuklu-arabali-143");
    expect(cubuklu?.id).not.toBe(arabali?.id);
  });
});

describe("classifyEndpoint — iskele / ring / bilinmeyen ayrımı", () => {
  it("gerçek iskeleyi PIER olarak sınıflandırır", () => {
    expect(classifyEndpoint("Kadıköy").kind).toBe("PIER");
    expect(classifyEndpoint("Kabataş").kind).toBe("PIER");
  });

  it("ring adlarını iskele saymaz", () => {
    expect(classifyEndpoint("Adalar Ring (Bostancı)").kind).toBe("ROUTE");
    expect(classifyEndpoint("Gece Ring (Karaköy - Beşiktaş - Kadıköy)").kind).toBe("ROUTE");
  });

  it("iki iskele adı içeren ring adı İSKELE olarak eşleşmez (regresyon)", () => {
    const r = classifyEndpoint("Küçüksu - Anadolu Hisarı Ring");
    expect(r.kind).toBe("ROUTE");
    expect(r.pier).toBeUndefined();
  });

  it("tanınmayan adı UNKNOWN döner, tahmin üretmez", () => {
    expect(classifyEndpoint("Uzay İskelesi").kind).toBe("UNKNOWN");
    expect(classifyEndpoint("").kind).toBe("UNKNOWN");
    expect(classifyEndpoint(null).kind).toBe("UNKNOWN");
  });

  it("alias ve büyük harf yazımını kanonik kayda çevirir", () => {
    expect(classifyEndpoint("BEŞİKTAŞ").pier?.name).toBe("Beşiktaş");
    expect(classifyEndpoint("Anadolu Hisarı").pier?.name).toBe("Anadoluhisarı");
    expect(classifyEndpoint("Pendik").pier?.name).toBe("Pendik İDO");
  });

  it("isRouteEndpoint yalnız ring/tur adlarında true döner", () => {
    expect(isRouteEndpoint("Adalar Ring (Bostancı)")).toBe(true);
    expect(isRouteEndpoint("Kadıköy")).toBe(false);
  });

  it("her ring kaydı kanıt taşır", () => {
    expect(ROUTE_ENTITIES.length).toBeGreaterThan(0);
    for (const r of ROUTE_ENTITIES) {
      expect(r.kind).toBe("ROUTE");
      expect(r.reason.length).toBeGreaterThan(10);
      expect(r.evidence.length).toBeGreaterThan(10);
    }
  });
});

describe("piers.ts — yeni resmî adlar tanınır, koordinat uydurulmaz", () => {
  it("resmî dizinden gelen adlar normalize edilir", () => {
    expect(normalizePierName("ASIYAN")).toBe("Aşiyan");
    expect(normalizePierName("Eyüpsultan")).toBe("Eyüpsultan");
    expect(normalizePierName("Sütlüce")).toBe("Sütlüce");
    expect(normalizePierName("Rumeli Kavağı")).toBe("Rumeli Kavağı");
  });

  it("kısa ad başka adla karışmaz (Fener ≠ Fenerbahçe)", () => {
    expect(isKnownPier("Fener")).toBe(true);
    expect(isKnownPier("Fenerbahçe")).toBe(false);
    expect(normalizePierName("Fenerbahçe")).toBe("Fenerbahçe");
  });

  it("koordinatı olmayan iskeleler PENDING listesinde görünür", () => {
    const pending = pendingCoordinatePiers().map((p) => p.name);
    expect(pending).toContain("Aşiyan");
    expect(pending).toContain("Küçüksu");
    expect(pending).not.toContain("Kadıköy");
  });

  it("koordinat durumu ISTANBUL_PIERS ile tutarlıdır (uydurma koordinat yok)", () => {
    for (const p of PIER_CATALOG) {
      if (p.coordinates === "REGISTERED") {
        expect(isKnownPier(p.name)).toBe(true);
      }
    }
  });
});

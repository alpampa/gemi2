import { describe, expect, it } from "vitest";
import {
  findOperatorBySlug,
  isRegisteredOperator,
  operatorDetailHref,
  operatorSlug,
} from "@/lib/utils/operator-slug";

describe("operatorSlug", () => {
  it("Türkçe harfleri ASCII'ye katlar", () => {
    expect(operatorSlug("Şehir Hatları")).toBe("sehir-hatlari");
    expect(operatorSlug("Dentur Avrasya")).toBe("dentur-avrasya");
    expect(operatorSlug("İDO")).toBe("ido");
    expect(operatorSlug("Çengelköy")).toBe("cengelkoy");
  });

  it("boşluk ve simgeleri tek tireye indirger", () => {
    expect(operatorSlug("  Mavi   Marmara  ")).toBe("mavi-marmara");
    expect(operatorSlug("Prens Tur")).toBe("prens-tur");
  });

  it("boş girdide boş döner", () => {
    expect(operatorSlug("   ")).toBe("");
  });
});

describe("findOperatorBySlug", () => {
  it("görünen ad slug'ını çözer", () => {
    expect(findOperatorBySlug("sehir-hatlari")?.name).toBe("Şehir Hatları");
  });

  it("kısa ad slug'ını da çözer", () => {
    expect(findOperatorBySlug("dentur")?.name).toBe("Dentur Avrasya");
  });

  it("bilinmeyen slug için firma uydurmaz", () => {
    expect(findOperatorBySlug("olmayan-firma")).toBeUndefined();
    expect(findOperatorBySlug("")).toBeUndefined();
  });
});

describe("operatorDetailHref / isRegisteredOperator", () => {
  it("uygulama içi detay adresi üretir", () => {
    expect(operatorDetailHref("Şehir Hatları")).toBe("/iptaller/sehir-hatlari");
    expect(operatorDetailHref("Dentur Avrasya")).toBe("/iptaller/dentur-avrasya");
  });

  it("kayıtlı firmayı tanır, kayıtsızı tanımaz", () => {
    expect(isRegisteredOperator("Turyol")).toBe(true);
    expect(isRegisteredOperator("Test Kaynağı")).toBe(false);
  });
});

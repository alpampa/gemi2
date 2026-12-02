import { describe, expect, it } from "vitest";
import {
  ISTANBUL_FERRY_FLEET,
  activeFleet,
  isVesselVerified,
  verifiedFleet,
} from "@/lib/agents/fleet-registry";

describe("fleet-registry — gemi kaydı kaynak kapısı", () => {
  it("her gemi kaydı doğrulama düzeyi taşır", () => {
    for (const v of ISTANBUL_FERRY_FLEET) {
      expect(v.verification, `${v.name} verification eksik`).toMatch(/^(WIKIPEDIA|UNVERIFIED)$/);
    }
  });

  it("doğrulanmış gemiler en az bir kaynak adresi taşır", () => {
    for (const v of verifiedFleet()) {
      expect(v.sources?.length, `${v.name} kaynak yok`).toBeGreaterThan(0);
      for (const s of v.sources ?? []) {
        expect(s.url).toMatch(/^https:\/\//);
        expect(s.publisher.length).toBeGreaterThan(0);
        expect(s.checkedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      }
    }
  });

  it("doğrulanmamış gemide kaynak listesi boş ve not zorunludur", () => {
    const unverified = ISTANBUL_FERRY_FLEET.filter((v) => v.verification === "UNVERIFIED");
    expect(unverified.length).toBeGreaterThan(0);
    for (const v of unverified) {
      expect(v.sources, `${v.name} kaynak uydurulmamalı`).toEqual([]);
      expect(v.note, `${v.name} doğrulanmadı açıklaması yok`).toBeTruthy();
    }
  });

  it("hizmetten alınmış gemi canlı filoda sayılmaz", () => {
    const retired = ISTANBUL_FERRY_FLEET.filter((v) => v.status === "RETIRED");
    const active = activeFleet();
    for (const v of retired) {
      expect(active.some((a) => a.name === v.name)).toBe(false);
      expect(v.assignedLines).toEqual([]);
    }
  });

  it("çelişkili gemi doğrulanmış sayılmaz", () => {
    const fenerbahce = ISTANBUL_FERRY_FLEET.find((v) => v.name === "Fenerbahçe");
    expect(fenerbahce).toBeTruthy();
    expect(isVesselVerified(fenerbahce!)).toBe(false);
    expect(fenerbahce!.note).toContain("ÇELİŞKİ");
  });

  it("isVesselVerified alan yoksa güvenli tarafta kalır (false)", () => {
    expect(isVesselVerified({})).toBe(false);
    expect(isVesselVerified({ verification: "UNVERIFIED" })).toBe(false);
    expect(isVesselVerified({ verification: "WIKIPEDIA" })).toBe(true);
  });

  it("gemi adları benzersizdir", () => {
    const names = ISTANBUL_FERRY_FLEET.map((v) => v.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it("doğrulanmış gemi kapasitesi pozitiftir", () => {
    for (const v of verifiedFleet()) {
      if (v.status === "RETIRED") continue;
      expect(v.capacityPax, `${v.name} kapasite`).toBeGreaterThan(0);
    }
  });
});

import { describe, it, expect } from "vitest";
import { getLiveOrOfficialSchedules, hasTariffEvidence } from "@/lib/agents/timetable-engine";
import { SCHEDULE_EXPIRY_DAYS } from "@/lib/utils/data-freshness";
import { OFFICIAL_SCHEDULES_DATA } from "@/lib/data/official-schedules";
import {
  BOSTANCI_SEHIRHATLARI_SOURCE,
  BOSTANCI_SEHIRHATLARI_VERIFIED_AT,
} from "@/lib/data/bostanci-sehirhatlari-schedules";

const now = Date.parse(BOSTANCI_SEHIRHATLARI_VERIFIED_AT);
const evidence = {
  operator: "Şehir Hatları" as const,
  sourceUrl: BOSTANCI_SEHIRHATLARI_SOURCE,
  verifiedAt: BOSTANCI_SEHIRHATLARI_VERIFIED_AT,
};

describe("tarife yayın kapısı", () => {
  it("yalnız geçerli işletmeci adresi ve doğrulama damgasını kabul eder", () => {
    expect(hasTariffEvidence(evidence, now)).toBe(true);
    expect(hasTariffEvidence({ ...evidence, sourceUrl: undefined }, now)).toBe(false);
    expect(hasTariffEvidence({ ...evidence, sourceUrl: "https://example.org/tarife" }, now)).toBe(false);
    expect(hasTariffEvidence({ ...evidence, verifiedAt: undefined }, now)).toBe(false);
    expect(hasTariffEvidence({ ...evidence, verifiedAt: "2026-11-05" }, now)).toBe(false);
    expect(hasTariffEvidence({ ...evidence, verifiedAt: "invalid" }, now)).toBe(false);
    expect(hasTariffEvidence(evidence, now - 1)).toBe(false);
    expect(hasTariffEvidence({ ...evidence, publicationStatus: "QUARANTINED" }, now)).toBe(false);
    expect(hasTariffEvidence({ ...evidence, verifiedAt: "2026-02-30T00:00:00Z" }, now)).toBe(false);
    expect(hasTariffEvidence({ ...evidence, sourceUrl: "https://sehirhatlari.istanbul.evil.test/tarife" }, now)).toBe(false);
  });

  it("aynı sefer kimliğindeki çelişkili kayıtların ikisini de gizler", async () => {
    const trip = OFFICIAL_SCHEDULES_DATA.find((row) => row.id.startsWith("sh-bostanci-"))!;
    const length = OFFICIAL_SCHEDULES_DATA.length;
    try {
      OFFICIAL_SCHEDULES_DATA.push({ ...trip, departureTime: trip.departureTime === "05:00" ? "06:00" : "05:00" });
      const result = await getLiveOrOfficialSchedules({ nowMs: now });
      expect(result.schedules.some((row) => row.id === trip.id)).toBe(false);
    } finally {
      OFFICIAL_SCHEDULES_DATA.splice(length);
    }
  }, 30_000);

  it("yayımlanan seferler doğrudan kaynak ve doğrulama zamanı taşır", async () => {
    const { schedules, dataQuality } = await getLiveOrOfficialSchedules({ nowMs: now });
    expect(schedules.some((trip) => trip.id.startsWith("sh-bostanci-"))).toBe(true);
    expect(dataQuality!.undatedCount).toBeGreaterThan(0);
    expect(dataQuality!.totalCount).toBe(schedules.length + dataQuality!.expiredCount + dataQuality!.undatedCount);
    for (const trip of schedules) {
      expect(trip.sourceUrl).toBeTruthy();
      expect(trip.verifiedAt).toBeTruthy();
      expect(trip.freshnessLevel).not.toBe("UNKNOWN");
      expect(Date.parse(trip.verifiedAt!)).toBeLessThanOrEqual(now);
    }
  }, 30_000);

  it("doğrulama süresi dolan seferleri gizler", async () => {
    const result = await getLiveOrOfficialSchedules({ nowMs: now + (SCHEDULE_EXPIRY_DAYS + 1) * 86_400_000 });
    expect(result.schedules.some((trip) => trip.id.startsWith("sh-bostanci-"))).toBe(false);
    expect(result.dataQuality!.expiredCount).toBeGreaterThan(0);
  }, 30_000);
});

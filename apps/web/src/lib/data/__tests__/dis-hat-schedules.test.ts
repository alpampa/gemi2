import { describe, expect, it } from "vitest";
import { OFFICIAL_SCHEDULES_DATA } from "@/lib/data/official-schedules";
import {
  DIS_HAT_UNVERIFIED_NOTE,
  TURYOL_DIS_HAT_VERIFIED_AT,
} from "@/lib/data/dis-hat-schedules";
import { tripMatchesCategory } from "@/lib/utils/schedule-category";

/**
 * DIŞ HATLAR DOĞRULAMA TESTLERİ
 *
 * Kaynak: turyol.com resmî tarife servisi (03.12.2026). Bu testler verinin
 * UYDURULMADIĞINI kilitler: yalnızca kaynakta yazan saat/gün/ücret bulunur,
 * İstanbul içi hattı Dış Hatlar'a sızmaz ve İDO adına doğrulanmamış sefer
 * üretilmez.
 */
describe("Dış Hatlar (İstanbul dışı seferler)", () => {
  const disHatTrips = OFFICIAL_SCHEDULES_DATA.filter((t) => t.category === "DIS_HATLAR");

  it("kaynağı doğrulanmış dış hat seferleri vardır", () => {
    expect(disHatTrips.length).toBeGreaterThan(0);
  });

  it("her dış hat seferi Yalova ili iskelelerinden birine bağlıdır", () => {
    const outside = ["Çınarcık", "Kocadere", "Esenköy"];
    for (const trip of disHatTrips) {
      const touchesOutside =
        outside.includes(trip.origin) || outside.includes(trip.destination);
      expect(touchesOutside, `${trip.origin}→${trip.destination}`).toBe(true);
    }
  });

  it("İstanbul içi hiçbir sefer dış hat sayılmaz", () => {
    const insideOnly = disHatTrips.filter(
      (t) => t.origin === "Kadıköy" && t.destination === "Eminönü"
    );
    expect(insideOnly).toEqual([]);
  });

  it("İDO adına doğrulanmamış dış hat seferi üretilmez", () => {
    const ido = disHatTrips.filter((t) => t.operator === "İDO");
    expect(ido).toEqual([]);
  });

  it("saat ve ücret kaynaktan gelir, varış saati uydurulmaz", () => {
    for (const trip of disHatTrips) {
      expect(trip.departureTime).toMatch(/^\d{2}:\d{2}$/);
      expect(trip.price).toBe("400 ₺");
      expect(trip.priceSource).toBe("official-operator");
      expect(trip.arrivalTime).toBeUndefined();
      expect(trip.sourceUrl).toBe("https://www.turyol.com/Home/Tarifeler");
      expect(trip.verifiedAt).toBe(TURYOL_DIS_HAT_VERIFIED_AT);
    }
  });

  it("gidiş seferleri yalnızca Cuma+Cumartesi, dönüş yalnızca Cumartesi+Pazar", () => {
    const outbound = disHatTrips.filter((t) => t.origin === "Kadıköy" || t.origin === "Eminönü");
    const inbound = disHatTrips.filter((t) => t.origin !== "Kadıköy" && t.origin !== "Eminönü");

    expect(outbound.length).toBeGreaterThan(0);
    expect(inbound.length).toBeGreaterThan(0);
    for (const trip of outbound) {
      // Kaynak: "Seferler Hafta İçi Sadece Cuma Günleri Yapılır"
      expect(trip.runsOnWeekdays).toEqual([5, 6]);
      expect(trip.runsSunday).toBe(false);
      expect(trip.serviceNote).toContain("Cuma");
    }
    for (const trip of inbound) {
      // Kaynak: "Hafta içi Seferimiz Yoktur"
      expect(trip.runsOnWeekdays).toEqual([6, 7]);
      expect(trip.runsWeekday).toBe(false);
      expect(trip.serviceNote).toContain("hafta içi sefer yoktur");
    }
  });

  it("Turyol hem İstanbul içi hem dış hat tarifesine sahiptir (çift bölüm)", () => {
    const turyolAll = OFFICIAL_SCHEDULES_DATA.filter((t) => t.operator === "Turyol");
    expect(turyolAll.some((t) => t.category === "DIS_HATLAR")).toBe(true);
    expect(turyolAll.some((t) => t.category === "BOGAZ" || t.category === "ADALAR")).toBe(true);
  });

  it("İDO eksik kapsamı yolcuya açıkça söylenir", () => {
    expect(DIS_HAT_UNVERIFIED_NOTE).toContain("İDO");
    expect(DIS_HAT_UNVERIFIED_NOTE).toContain("doğrulanamadı");
  });
  it("motor gün listesini DTO'ya taşır ve Perşembe günü Cuma seferini 'bugün' saymaz", async () => {
    // 03.12.2026 Perşembe. Eminönü→Çınarcık yalnızca Cuma+Cumartesi çalışır.
    const { checkTripRunsOnDay } = await import("@/lib/agents/timetable-engine");
    const trip = disHatTrips.find((t) => t.origin === "Eminönü" && t.destination === "Çınarcık");
    expect(trip).toBeDefined();
    if (!trip) return;

    const thursday = { isSunday: false, isHoliday: false, isSaturday: false, isoWeekday: 4 };
    const friday = { isSunday: false, isHoliday: false, isSaturday: false, isoWeekday: 5 };
    const saturday = { isSunday: false, isHoliday: false, isSaturday: true, isoWeekday: 6 };

    expect(checkTripRunsOnDay(trip, thursday).runsToday).toBe(false);
    expect(checkTripRunsOnDay(trip, friday).runsToday).toBe(true);
    expect(checkTripRunsOnDay(trip, saturday).runsToday).toBe(true);
  });
});

describe("tripMatchesCategory", () => {
  it("kaynakta yazılı kategori ada adı sezgisinden önce gelir", () => {
    const trip = { origin: "Kadıköy", destination: "Çınarcık", category: "DIS_HATLAR" as const };
    expect(tripMatchesCategory(trip, "DIS_HATLAR")).toBe(true);
    // Ada adı geçmediği için eski sezgi bunu Boğaz sayardı; artık saymaz.
    expect(tripMatchesCategory(trip, "BOGAZ")).toBe(false);
    expect(tripMatchesCategory(trip, "ADALAR")).toBe(false);
  });

  it("kategori yazılı değilse uç iskelelerden dört kategori belirlenir", () => {
    expect(
      tripMatchesCategory({ origin: "Bostancı", destination: "Büyükada" }, "ADALAR")
    ).toBe(true);
    expect(
      tripMatchesCategory({ origin: "Kadıköy", destination: "Karaköy" }, "IC_HATLAR")
    ).toBe(true);
    expect(
      tripMatchesCategory({ origin: "Kadıköy", destination: "Karaköy" }, "DIS_HATLAR")
    ).toBe(false);
  });

  it("ALL her seferi kapsar", () => {
    expect(
      tripMatchesCategory({ origin: "Kadıköy", destination: "Çınarcık" }, "ALL")
    ).toBe(true);
  });
});

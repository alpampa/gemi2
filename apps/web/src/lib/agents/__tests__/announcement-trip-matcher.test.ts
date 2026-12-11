import { syntheticTariff } from "./helpers/synthetic-tariff";
import { describe, expect, it } from "vitest";
import { matchAnnouncementToTrips } from "@/lib/agents/announcement-trip-matcher";
import type { OperatorAnnouncement } from "@/lib/types/announcement";

/**
 * REGRESYON: "Boğaz Turu iptal" duyurusu, güzergâhında "Boğaz" geçen TÜM
 * Şehir Hatları seferlerini eşleştiriyordu (437 kayıt). Bölge adı tek bir
 * iskele değildir; somut iskele yoksa eşleşme üretilmemelidir.
 */
function today(): string {
  const p = new Intl.DateTimeFormat("tr-TR", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .format(new Date())
    .split(".");
  return `${p[0]}.${p[1]}.${p[2]}`;
}

function announcement(overrides: Partial<OperatorAnnouncement>): OperatorAnnouncement {
  return {
    id: "test-1",
    operator: "Şehir Hatları",
    title: "İptal Seferler",
    body: "",
    type: "CANCELLED_TRIPS",
    publishedAt: today(),
    publishedAtSource: "SOURCE",
    sourceUrl: overrides.operator === "Dentur Avrasya" ? "https://www.denturavrasya.com/tr-TR/duyurular" : "https://sehirhatlari.istanbul/tr/iptal-seferler",
    sourceVerified: true,
    ...overrides,
  };
}

describe("matchAnnouncementToTrips — bölge adı geniş eşleşmesi", () => {
  it("yalnızca 'Boğaz Turu' iptali tüm Boğaz seferlerini işaretlemez", () => {
    const matched = matchAnnouncementToTrips(
      announcement({
        title: "Boğaz Turu İptali",
        body: "Boğaz Turu ve Kısa Boğaz Turu seferlerimiz iptal edilmiştir.",
      }), { nowMs:Date.now(), trips:syntheticTariff(Date.now()-1000) }
    );
    expect(matched).toEqual([]);
  });

  it("'Haliç' tek başına somut iskele sayılmaz", () => {
    const matched = matchAnnouncementToTrips(
      announcement({
        title: "Haliç hattı bilgilendirme",
        body: "Haliç seferlerimiz iptal edilmiştir.",
      }), { nowMs:Date.now(), trips:syntheticTariff(Date.now()-1000) }
    );
    // Somut iskele yok ve Adalar da değil → eşleşme yok.
    expect(matched.every((d) => d.confidence === "UNCERTAIN")).toBe(true);
  });

  it("açık 'adalar seferleri iptal' metni Adalar seferlerini KESİN sayar", () => {
    const matched = matchAnnouncementToTrips(
      announcement({
        operator: "Dentur Avrasya",
        title: "Adalar Sefer İptali",
        body: "Olumsuz hava koşulları nedeniyle adalar seferlerimiz gün boyu iptal edilmiştir.",
      }), { nowMs:Date.now(), trips:syntheticTariff(Date.now()-1000) }
    );
    expect(matched.length).toBeGreaterThan(0);
    expect(matched.every((d) => d.confidence === "CONFIRMED")).toBe(true);
  });

  it("somut iskele içeren duyuru yine eşleşir (regresyon değil)", () => {
    const matched = matchAnnouncementToTrips(
      announcement({
        title: "Kadıköy sefer iptali",
        body: "Kadıköy hattında bazı seferler iptal edilmiştir.",
      }), { nowMs:Date.now(), trips:syntheticTariff(Date.now()-1000) }
    );
    expect(matched.length).toBeGreaterThan(0);
  });
});

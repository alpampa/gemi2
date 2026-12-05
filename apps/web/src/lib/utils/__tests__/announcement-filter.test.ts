import { describe, it, expect } from "vitest";
import { isAnnouncementCurrent, announcementMatchesCategory } from "@/lib/utils/announcement-filter";
import type { OperatorAnnouncement } from "@/lib/types/announcement";

type CurrentInput = Pick<
  OperatorAnnouncement,
  "title" | "body" | "type" | "publishedAt"
>;

/** Sabit "şimdi": 19 Ekim 2026, 00:16 (yerel). Takvim günü mantığı test edilir. */
const NOW = new Date(2026, 9, 19, 0, 16).getTime();

function ann(partial: Partial<CurrentInput>): CurrentInput {
  return {
    title: "İptal Seferler",
    body: "Kadıköy - Büyükada seferleri iptal edilmiştir.",
    type: "CANCELLED_TRIPS",
    publishedAt: undefined,
    ...partial,
  };
}

describe("isAnnouncementCurrent — iptal duyuruları yalnızca yayınlandığı GÜN geçerlidir", () => {
  it("REGRESYON: dünün iptal duyurusu bugün ELENİR (off-by-one)", () => {
    // 18.10.2026 yayını, 19.10.2026'da gösterilmemeli (eski `diffDays > 1` hatası bunu gösteriyordu).
    expect(isAnnouncementCurrent(ann({ publishedAt: "18.10.2026" }), NOW)).toBe(false);
  });

  it("aynı günün iptal duyurusu gösterilir", () => {
    expect(isAnnouncementCurrent(ann({ publishedAt: "19.10.2026" }), NOW)).toBe(true);
  });

  it("iki gün önceki iptal duyurusu gösterilmez", () => {
    expect(isAnnouncementCurrent(ann({ publishedAt: "17.10.2026" }), NOW)).toBe(false);
  });

  it("tarihsiz iptal kaydı GÖSTERİLMEZ (kaynak tarih vermediyse 'bugün' iddiası kurulamaz)", () => {
    // Ürün sözleşmesi (announcement-filter.ts): iptal duyurusu ancak açık bir
    // yayın tarihi taşıyorsa ve o tarih bugünse geçerlidir. Tarihsiz kaydı
    // gösterip "bugün iptal var" demek, kaynağın söylemediği bir bilgiyi
    // uydurmak olurdu. Canlı akışlarda (MM feed / Turyol popup) parsers
    // `publishedAt` alanını kaynağın kendi tarihinden doldurur; bu yüzden
    // gerçek kayıtlar tarihsiz kalmaz.
    const a = ann({ publishedAt: undefined });
    expect(isAnnouncementCurrent(a, NOW)).toBe(false);
  });

  it("tarihsiz kayıt tarama günüyle damgalanınca ertesi gün ELENİR", () => {
    expect(isAnnouncementCurrent(ann({ publishedAt: "19.10.2026" }), NOW)).toBe(true);
    const nextDay = new Date(2026, 9, 20, 0, 16).getTime();
    expect(isAnnouncementCurrent(ann({ publishedAt: "19.10.2026" }), nextDay)).toBe(false);
  });
});

describe("isAnnouncementCurrent — genel duyurular 14 günlük pencere", () => {
  it("14 gün içindeki genel duyuru gösterilir", () => {
    expect(
      isAnnouncementCurrent(
        ann({ type: "INFO", title: "Sefer bilgilendirmesi", body: "Detaylar uygulamada.", publishedAt: "10.10.2026" }),
        NOW
      )
    ).toBe(true);
  });

  it("14 günden eski genel duyuru gösterilmez", () => {
    expect(
      isAnnouncementCurrent(
        ann({ type: "INFO", title: "Sefer bilgilendirmesi", body: "Detaylar uygulamada.", publishedAt: "01.10.2026" }),
        NOW
      )
    ).toBe(false);
  });
});

describe("announcementMatchesCategory — kategori bazlı duyuru filtresi", () => {
  it("İDO Bursa-Armutlu Dış Hat duyurusu Adalar ve Boğaz sekmelerinde GİZLENİR, Dış Hatlarda GÖSTERİLİR", () => {
    const idoDisHat = {
      operator: "İDO",
      type: "SCHEDULE_CHANGE" as const,
      title: "Bursa-Armutlu-Armutlu Tatil Köyü-Yenikapı-Kadıköy 06.12.2026 Seferi",
      body: "Dış hat sefer saat düzenlemesi.",
    };
    expect(announcementMatchesCategory(idoDisHat, "ADALAR")).toBe(false);
    expect(announcementMatchesCategory(idoDisHat, "BOGAZ")).toBe(false);
    expect(announcementMatchesCategory(idoDisHat, "DIS_HATLAR")).toBe(true);
    expect(announcementMatchesCategory(idoDisHat, "ALL")).toBe(true);
  });

  it("Maltepe-Adalar duyurusu Adalar'da gösterilir, Boğaz'da gizlenir", () => {
    const adalarDuyuru = {
      operator: "Şehir Hatları",
      type: "SCHEDULE_CHANGE" as const,
      title: "Maltepe-Adalar Hattı Sefer Saat Düzenlemeleri",
      body: "",
    };
    expect(announcementMatchesCategory(adalarDuyuru, "ADALAR")).toBe(true);
    expect(announcementMatchesCategory(adalarDuyuru, "BOGAZ")).toBe(false);
    expect(announcementMatchesCategory(adalarDuyuru, "DIS_HATLAR")).toBe(false);
  });

  it("Hava uyarısı (WEATHER) tüm kategorilerde görünür", () => {
    const lodos = {
      operator: "Şehir Hatları",
      type: "WEATHER" as const,
      title: "Lodos Uyarısı",
      body: "Güneybatı rüzgarı.",
    };
    expect(announcementMatchesCategory(lodos, "ADALAR")).toBe(true);
    expect(announcementMatchesCategory(lodos, "BOGAZ")).toBe(true);
    expect(announcementMatchesCategory(lodos, "DIS_HATLAR")).toBe(true);
  });
});

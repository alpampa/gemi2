import { describe, expect, it } from "vitest";
import { buildAnnouncementsPayload } from "@/lib/agents/announcements-response";
import { OFFICIAL_SCHEDULES_DATA } from "@/lib/data/official-schedules";
import type { OperatorAnnouncement } from "@/lib/types/announcement";

const TODAY_TR = "04.12.2026";
const NOW_MS = new Date(2026, 11, 4, 12, 0).getTime();

describe("buildAnnouncementsPayload — canlı ve snapshot duyuru birleştirme", () => {
  it("yerel toplayıcıdan gelen bugünkü Şehir Hatları iptalini sefer kartlarına (disruptions) işler", () => {
    const sampleShTrip = OFFICIAL_SCHEDULES_DATA.find(
      (t) => t.operator === "Şehir Hatları" && t.origin === "Bostancı" && t.destination === "Kabataş",
    );
    expect(sampleShTrip).toBeDefined();

    const shCancel: OperatorAnnouncement = {
      id: "sh-status-04.12.2026",
      operator: "Şehir Hatları",
      title: `İptal Seferler — ${TODAY_TR}`,
      body: `Hava muhalefeti nedeniyle ${sampleShTrip!.origin}-${sampleShTrip!.destination} ${sampleShTrip!.departureTime} seferi iptal edilmiştir.`,
      type: "CANCELLED_TRIPS",
      publishedAt: TODAY_TR,
      publishedAtSource: "SOURCE",
      sourceUrl: "https://sehirhatlari.istanbul/tr/iptal-seferler",
      sourceVerified: true,
    };

    const result = buildAnnouncementsPayload({
      rawAnnouncements: [shCancel],
      coverage: [
        {
          operator: "Şehir Hatları",
          status: "SCANNED",
          usedFallback: true,
          announcementCount: 1,
          url: "https://sehirhatlari.istanbul/tr/iptal-seferler",
        },
      ],
      health: [],
      todayTr: TODAY_TR,
      nowMs: NOW_MS,
    });

    expect(result.announcements).toHaveLength(1);
    expect(result.disruptions.some((d) => d.tripId === sampleShTrip!.id && d.kind === "CANCELLED")).toBe(true);
    expect(result.disruptions[0].freshness).toBe("STALE");
  });

  it("FAILED durumdaki operatör için asla sahte disruption üretmez", () => {
    const staleCancel: OperatorAnnouncement = {
      id: "den-old",
      operator: "Dentur Avrasya",
      title: "Beşiktaş - Kadıköy Sefer İptali",
      body: "10:00 Beşiktaş - Kadıköy seferi iptal edilmiştir.",
      type: "CANCELLED_TRIPS",
      publishedAt: TODAY_TR,
      publishedAtSource: "SOURCE",
      sourceUrl: "https://www.denturavrasya.com/tr-TR/duyurular",
      sourceVerified: true,
    };

    const result = buildAnnouncementsPayload({
      rawAnnouncements: [staleCancel],
      coverage: [
        {
          operator: "Dentur Avrasya",
          status: "FAILED",
          usedFallback: true,
          url: "https://www.denturavrasya.com/tr-TR/duyurular",
        },
      ],
      health: [],
      todayTr: TODAY_TR,
      nowMs: NOW_MS,
    });

    expect(result.disruptions).toHaveLength(0);
  });

  it("AnnouncementBanner için güncel EXTRA_SERVICE / SCHEDULE_CHANGE duyurularını geçirir", () => {
    const extra: OperatorAnnouncement = {
      id: "sh-extra-1",
      operator: "Şehir Hatları",
      title: "04.12.2026 Ek Sefer Duyurusu",
      body: "Adalar hattında ek sefer konulmuştur.",
      type: "EXTRA_SERVICE",
      publishedAt: TODAY_TR,
      publishedAtSource: "SOURCE",
      sourceUrl: "https://sehirhatlari.istanbul/tr/duyurular",
      sourceVerified: true,
    };

    const result = buildAnnouncementsPayload({
      rawAnnouncements: [extra],
      coverage: [{ operator: "Şehir Hatları", status: "SCANNED" }],
      health: [],
      todayTr: TODAY_TR,
      nowMs: NOW_MS,
    });

    expect(result.announcements.map((a) => a.id)).toContain("sh-extra-1");
    expect(result.disruptions).toHaveLength(0);
  });
});

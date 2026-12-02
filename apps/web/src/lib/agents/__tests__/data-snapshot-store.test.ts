import { describe, expect, it } from "vitest";
import {
  getStoredAnnouncementsMeta,
  selectStoredAnnouncements,
  selectStoredSourceVerifications,
  selectTodaySourceAnnouncements,
  type AnnouncementsSnapshotFile,
} from "@/lib/agents/data-snapshot-store";
import type { OperatorAnnouncement } from "@/lib/types/announcement";

/**
 * Bu test dosyası BİLİNÇLİ olarak commit'li `announcements.json` içeriğine
 * sabitlenmez: snapshot her senkron turunda yeniden yazılır (kaynak sayfası
 * değişir, kayıt eklenir/çıkar). Testin ölçtüğü şey dosyanın o günkü hâli
 * değil, depo sözleşmesidir:
 *   - kaynaktan doğrulanmış yayın tarihi taşıyan kayıt yayımlanır,
 *   - tarihsiz kayıt snapshot günüyle damgalanıp "bugün" gibi sunulmaz.
 */
function record(
  overrides: Partial<OperatorAnnouncement> = {}
): OperatorAnnouncement {
  return {
    id: "sh-status-29.10.2026",
    operator: "Şehir Hatları",
    title: "İptal Seferler",
    type: "INFO",
    sourceUrl: "https://sehirhatlari.istanbul/tr/iptal-seferler",
    sourceVerified: true,
    ...overrides,
  };
}

function snapshot(
  announcements: OperatorAnnouncement[],
  operator = "Şehir Hatları"
): AnnouncementsSnapshotFile {
  return {
    generatedAt: "2026-10-29T14:20:00.000Z",
    sources: [
      {
        operator,
        fetchedAt: "2026-10-29T14:20:00.000Z",
        sourceUrl: "https://sehirhatlari.istanbul/tr/iptal-seferler",
        announcements,
      },
    ],
  };
}

describe("selectStoredAnnouncements — snapshot yayın sözleşmesi", () => {
  it("kaynaktan doğrulanmış yayın tarihi olan kayıt yayımlanır", () => {
    const stored = selectStoredAnnouncements(
      snapshot([
        record({ publishedAt: "29.10.2026", publishedAtSource: "SOURCE" }),
      ])
    );
    expect(stored).toHaveLength(1);
    expect(stored[0].publishedAt).toBe("29.10.2026");
    expect(stored[0].publishedAtSource).toBe("SOURCE");
  });

  it("tarihsiz kayıt snapshot günüyle DAMGALANMAZ (uydurma tarih yok)", () => {
    const stored = selectStoredAnnouncements(snapshot([record()]));
    expect(stored).toHaveLength(0);
  });

  it("SCAN_DAY damgalı kayıt yayımlanmaz (tarihi kaynak söylemedi)", () => {
    const stored = selectStoredAnnouncements(
      snapshot([
        record({ publishedAt: "29.10.2026", publishedAtSource: "SCAN_DAY" }),
      ])
    );
    expect(stored).toHaveLength(0);
  });

  it("bozuk/eksik snapshot çökmez, boş liste döner", () => {
    expect(selectStoredAnnouncements(undefined)).toEqual([]);
    expect(
      selectStoredAnnouncements({ generatedAt: "2026-10-29T14:20:00.000Z", sources: [] })
    ).toEqual([]);
  });
});

describe("selectTodaySourceAnnouncements — arşiv kurtarması sözleşmesi", () => {
  /**
   * NEDEN: canlı tarama veri merkezi IP'lerinden 403 alırken arşivdeki
   * BUGÜN tarihli doğrulanmış duyuru kullanılır. Kurtarma gevşek olursa
   * dünün iptali "bugün" gibi gösterilir; bu test o sınırı kilitler.
   */
  it("yalnız bugünün kaynak tarihli kaydı seçilir", () => {
    const picked = selectTodaySourceAnnouncements(
      [
        record({ id: "today", publishedAt: "02.12.2026", publishedAtSource: "SOURCE" }),
        record({ id: "yesterday", publishedAt: "01.12.2026", publishedAtSource: "SOURCE" }),
      ],
      "02.12.2026"
    );
    expect(picked.map((a) => a.id)).toEqual(["today"]);
  });

  it("kaynak tarihi doğrulanmamış (SCAN_DAY) kayıt kurtarmaya girmez", () => {
    const picked = selectTodaySourceAnnouncements(
      [record({ id: "scan-day", publishedAt: "02.12.2026", publishedAtSource: "SCAN_DAY" })],
      "02.12.2026"
    );
    expect(picked).toEqual([]);
  });

  it("boş/eksik liste çökmez", () => {
    expect(selectTodaySourceAnnouncements(undefined, "02.12.2026")).toEqual([]);
    expect(selectTodaySourceAnnouncements([], "02.12.2026")).toEqual([]);
  });
});

describe("selectStoredSourceVerifications — firma bazlı doğrulama damgası", () => {
  function withCoverage(
    status: "SCANNED" | "FAILED" | "NO_SOURCE",
    fetchedAt = "2026-12-02T10:33:57.808Z"
  ): AnnouncementsSnapshotFile {
    return {
      generatedAt: fetchedAt,
      coverage: [
        {
          operator: "Şehir Hatları",
          status,
          url: "https://sehirhatlari.istanbul/tr/iptal-seferler",
          announcementCount: 0,
        },
      ],
      sources: [
        {
          operator: "Şehir Hatları",
          fetchedAt,
          sourceUrl: "https://sehirhatlari.istanbul/tr/iptal-seferler",
          announcements: [],
        },
      ],
    };
  }

  it("başarılı taramanın gerçek çekim damgası okunur", () => {
    const [v] = selectStoredSourceVerifications(withCoverage("SCANNED"));
    expect(v).toEqual({
      operator: "Şehir Hatları",
      fetchedAt: "2026-12-02T10:33:57.808Z",
      status: "SCANNED",
    });
  });

  it("durumu FAILED olan kayıt 'doğrulandı' diye sunulmaz", () => {
    const [v] = selectStoredSourceVerifications(withCoverage("FAILED"));
    expect(v.status).toBe("FAILED");
  });

  it("kapsam raporu olmayan kayıt damga üretmez (uydurma yok)", () => {
    const snap = withCoverage("SCANNED");
    snap.coverage = [];
    expect(selectStoredSourceVerifications(snap)).toEqual([]);
  });
});

describe("getStoredAnnouncementsMeta", () => {
  it("commit'li snapshot'ın üretim zamanı ve kaynak sayısı raporlanır", () => {
    const meta = getStoredAnnouncementsMeta();
    // Değer senkronla değişir; sözleşme "geçerli ISO damga + sayı" olmasıdır.
    expect(Number.isNaN(Date.parse(meta.generatedAt ?? ""))).toBe(false);
    expect(meta.sourceCount).toBeGreaterThanOrEqual(0);
  });
});

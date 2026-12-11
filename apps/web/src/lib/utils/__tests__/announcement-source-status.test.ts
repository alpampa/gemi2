import { describe, it, expect } from "vitest";
import {
  describeSourceFetchError,
  selectUnverifiedSources,
  summarizeOperatorCoverage,
  type SourceCoverageLike,
} from "@/lib/utils/announcement-source-status";

/**
 * REGRESYON: Şehir Hatları'nın resmî iptal sayfası bulut IP'lerinden HTTP 403
 * döndürüyor. Kaynak düşünce iptal listesi sessizce boşalıyordu; kullanıcı
 * "iptal yok" sanıyordu. Bu modül o boşluğu "doğrulanamadı" durumuna çevirir.
 */

function cov(partial: Partial<SourceCoverageLike>): SourceCoverageLike {
  return { operator: "Şehir Hatları", status: "FAILED", ...partial };
}

describe("describeSourceFetchError — ham tarayıcı hatası kullanıcı diline çevrilir", () => {
  it("HTTP 403 ayrı ve anlaşılır biçimde raporlanır (proxy yedeği yok)", () => {
    const text = describeSourceFetchError(
      "Kaynak alınamadı — direct: HTTP 403: https://sehirhatlari.istanbul/tr/iptal-seferler"
    );
    expect(text).toContain("403");
    expect(text).toContain("doğrulanamadı");
  });

  it("eski snapshot'lardaki proxy parçalı metin de doğru ayrıştırılır", () => {
    // Geçmiş kayıtlarla geriye dönük uyumluluk: ayrıştırma metin tabanlıdır.
    const text = describeSourceFetchError(
      "Kaynak alınamadı — direct: HTTP 403: https://x | allorigins: timeout"
    );
    expect(text).toContain("403");
    expect(text).not.toContain("allorigins");
  });

  it("zaman aşımı 403 ile karıştırılmaz", () => {
    const text = describeSourceFetchError("direct: The operation was aborted due to timeout");
    expect(text).toContain("zamanında yanıt vermedi");
    expect(text).not.toContain("403");
  });

  it("bilinmeyen/boş hata için uydurma neden üretilmez", () => {
    expect(describeSourceFetchError(undefined)).toContain("doğrulanamadı");
    expect(describeSourceFetchError("")).toContain("doğrulanamadı");
    expect(describeSourceFetchError("beklenmeyen bir şey")).not.toContain("HTTP");
  });

  it("5xx sunucu hatası ayrı raporlanır", () => {
    expect(describeSourceFetchError("HTTP 503: https://x")).toContain("HTTP 5xx");
  });
});

describe("selectUnverifiedSources — erişilemeyen kaynaklar gizlenmez", () => {
  it("FAILED ve NO_SOURCE kaynaklar doğrulanamadı olarak görünür", () => {
    const result = selectUnverifiedSources([
      cov({ operator: "Şehir Hatları", status: "FAILED", url: "https://a" }),
      cov({ operator: "İDO", status: "NO_SOURCE" }),
      cov({ operator: "Turyol", status: "SCANNED" }),
    ]);
    expect(result).toHaveLength(2);
    expect(result[1].operator).toBe("İDO");
    expect(result[0].operator).toBe("Şehir Hatları");
    expect(result[0].url).toBe("https://a");
    expect(result[0].reason).toContain("doğrulanamadı");
  });

  it("aynı operatör bir kez listelenir (ilk kayıt korunur)", () => {
    const result = selectUnverifiedSources([
      cov({ operator: "Şehir Hatları", error: "HTTP 403: a" }),
      cov({ operator: "Şehir Hatları", error: "timeout" }),
    ]);
    expect(result).toHaveLength(1);
    expect(result[0].reason).toContain("403");
  });

  it("son deneme zamanı varsa aynen taşınır, yoksa uydurulmaz", () => {
    const result = selectUnverifiedSources([
      cov({ operator: "A", checkedAt: "2026-11-29T12:40:00.000Z" }),
      cov({ operator: "B" }),
    ]);
    expect(result[0].checkedAt).toBe("2026-11-29T12:40:00.000Z");
    expect(result[1].checkedAt).toBeUndefined();
  });

  it("boş/eksik girdi güvenli döner", () => {
    expect(selectUnverifiedSources(undefined)).toEqual([]);
    expect(selectUnverifiedSources(null)).toEqual([]);
    expect(selectUnverifiedSources([])).toEqual([]);
  });
});

describe("summarizeOperatorCoverage — 6 operatörün kapsama özeti", () => {
  it("iptal, normal, doğrulanamadı ve kaynak-yok sayılarını doğru ayırır", () => {
    const overview = summarizeOperatorCoverage({
      operators: ["Şehir Hatları", "Mavi Marmara", "Dentur Avrasya", "Turyol", "İDO", "Prens Tur"],
      coverage: [
        { operator: "Şehir Hatları", status: "SCANNED" },
        { operator: "Mavi Marmara", status: "SCANNED" },
        { operator: "Dentur Avrasya", status: "FAILED", error: "HTTP 503" },
        { operator: "Turyol", status: "SCANNED" },
        { operator: "İDO", status: "SCANNED" },
        { operator: "Prens Tur", status: "NO_SOURCE", note: "Web duyuru akışı yok" },
      ],
      cancelledOperators: new Set(["Şehir Hatları", "Mavi Marmara"]),
    });

    expect(overview.total).toBe(6);
    expect(overview.cancelledCount).toBe(2);
    expect(overview.unverifiedCount).toBe(1);
    expect(overview.noSourceCount).toBe(1);
    expect(overview.normalCount).toBe(2);
  });
});

/**
 * İPTAL KAYNAĞI DOĞRULAMA DURUMU
 *
 * KULLANICI KURALI (AGENTS.md): Resmî kaynağa erişilemiyorsa "iptal yok"
 * denemez. Erişilemeyen kaynak "doğrulanamadı" olarak gösterilir ve inceleme
 * için işaretlenir. Bu modül `/api/announcements` yanıtındaki `coverage`
 * kayıtlarını kullanıcıya gösterilecek dürüst duruma çevirir.
 *
 * NEDEN GEREKLİ: Kaynak düşünce iptal listesi boş kalıyordu; kullanıcı bunu
 * "iptal yok" sanıyordu. Sessiz boşluk, veri uydurmak kadar yanıltıcıdır.
 *
 * Saf fonksiyonlar: sunucu/istemci ayrımı yok, yan etki yok.
 */

export type SourceScanStatus = "SCANNED" | "FAILED" | "NO_SOURCE";

export interface SourceCoverageLike {
  partial?: boolean;
  operator: string;
  status: SourceScanStatus;
  url?: string;
  error?: string;
  checkedAt?: string;
  usedFallback?: boolean;
  note?: string;
}

export interface UnverifiedSource {
  operator: string;
  url?: string;
  /** Kullanıcıya gösterilecek kısa, eyleme dönüştürülebilir neden. */
  reason: string;
  /** Son deneme zamanı (ISO); bilinmiyorsa yok. */
  checkedAt?: string;
}

/**
 * Ham tarayıcı hatasını kullanıcı diline çevirir.
 *
 * Not: 02.12.2026'dan itibaren proxy yedeği (r.jina.ai / allorigins /
 * codetabs) kaldırıldı; hata metni artık yalnız "direct: ..." biçimindedir.
 * Eski snapshot'larda proxy parçaları bulunabileceği için ayrıştırma
 * metin içinde HTTP durum kodunu aramaya devam eder.
 */
export function describeSourceFetchError(error?: string): string {
  const raw = (error ?? "").trim();
  if (!raw) return "Resmî kaynağa erişilemedi; iptal bilgisi doğrulanamadı.";

  if (/HTTP\s*403\b/.test(raw)) {
    return "Resmî site isteği reddetti (HTTP 403); iptal bilgisi doğrulanamadı.";
  }
  if (/HTTP\s*429\b/.test(raw)) {
    return "Resmî site istek sınırı uyguladı (HTTP 429); iptal bilgisi doğrulanamadı.";
  }
  if (/HTTP\s*5\d{2}\b/.test(raw)) {
    return "Resmî site sunucu hatası döndürdü (HTTP 5xx); iptal bilgisi doğrulanamadı.";
  }
  if (/abort|timeout|zaman aşımı|ETIMEDOUT|ECONNRESET/i.test(raw)) {
    return "Resmî site zamanında yanıt vermedi; iptal bilgisi doğrulanamadı.";
  }
  if (/ENOTFOUND|EAI_AGAIN|getaddrinfo/i.test(raw)) {
    return "Resmî site adresi çözümlenemedi; iptal bilgisi doğrulanamadı.";
  }
  const http = raw.match(/HTTP\s*(\d{3})\b/);
  if (http) {
    return `Resmî site hata döndürdü (HTTP ${http[1]}); iptal bilgisi doğrulanamadı.`;
  }
  return "Resmî kaynağa erişilemedi; iptal bilgisi doğrulanamadı.";
}

/**
 * Canlı taraması başarısız olan kaynakları döndürür.
 *
 * - `FAILED`: kaynağa ulaşılamadı → iptal bilgisi EKSİK, gösterilmelidir.
 * - `NO_SOURCE`: resmî duyuru kaynağı yok (ör. İDO) → bu bir arıza değildir,
 *   iptal listesinde "doğrulanamadı" uyarısı üretmez.
 *
 * Aynı operatör birden çok kez gelirse ilk kayıt korunur.
 */
export function selectUnverifiedSources(
  coverage: readonly SourceCoverageLike[] | undefined | null
): UnverifiedSource[] {
  if (!coverage || coverage.length === 0) return [];
  const seen = new Set<string>();
  const result: UnverifiedSource[] = [];
  for (const item of coverage) {
    if (item.status !== "FAILED" && item.status !== "NO_SOURCE" && !item.partial) continue;
    if (seen.has(item.operator)) continue;
    seen.add(item.operator);
    result.push({
      operator: item.operator,
      url: item.url,
      reason: item.partial ? "Bazı resmî kanallar okunamadı; duyuru kapsamı eksik olabilir." : item.status === "NO_SOURCE" ? (item.note ?? "Resmî kaynak izlenemiyor; iptal bilgisi doğrulanamadı.") : describeSourceFetchError(item.error),
      checkedAt: item.checkedAt,
    });
  }
  return result;
}

export type OperatorHealthKind = "CANCELLED" | "NORMAL" | "UNVERIFIED" | "NO_SOURCE";

export interface OperatorCoverageSummaryItem {
  operator: string;
  kind: OperatorHealthKind;
  note?: string;
  checkedAt?: string;
}

export interface OperatorCoverageOverview {
  total: number;
  cancelledCount: number;
  normalCount: number;
  unverifiedCount: number;
  noSourceCount: number;
  items: OperatorCoverageSummaryItem[];
}

export function summarizeOperatorCoverage(input: {
  operators: readonly string[];
  coverage?: readonly (SourceCoverageLike & { note?: string })[] | null;
  cancelledOperators?: ReadonlySet<string>;
  unverifiedOperators?: ReadonlySet<string>;
}): OperatorCoverageOverview {
  const byOp = new Map<string, SourceCoverageLike & { note?: string }>();
  for (const item of input.coverage ?? []) {
    if (!byOp.has(item.operator)) {
      byOp.set(item.operator, item);
    }
  }

  const items: OperatorCoverageSummaryItem[] = [];
  let cancelledCount = 0;
  let normalCount = 0;
  let unverifiedCount = 0;
  let noSourceCount = 0;

  for (const operator of input.operators) {
    const cov = byOp.get(operator);
    if (input.cancelledOperators?.has(operator)) {
      cancelledCount += 1;
      items.push({
        operator,
        kind: "CANCELLED",
        note: cov?.note,
        checkedAt: cov?.checkedAt,
      });
    } else if (cov?.status === "NO_SOURCE") {
      noSourceCount += 1;
      items.push({
        operator,
        kind: "NO_SOURCE",
        note: cov.note,
        checkedAt: cov.checkedAt,
      });
    } else if (!cov || cov.status === "FAILED" || cov.partial || input.unverifiedOperators?.has(operator)) {
      unverifiedCount += 1;
      items.push({
        operator,
        kind: "UNVERIFIED",
        note: cov ? describeSourceFetchError(cov.error) : "Resmî kaynak doğrulanamadı.",
        checkedAt: cov?.checkedAt,
      });
    } else {
      normalCount += 1;
      items.push({
        operator,
        kind: "NORMAL",
        note: cov?.note,
        checkedAt: cov?.checkedAt,
      });
    }
  }

  return {
    total: items.length,
    cancelledCount,
    normalCount,
    unverifiedCount,
    noSourceCount,
    items,
  };
}

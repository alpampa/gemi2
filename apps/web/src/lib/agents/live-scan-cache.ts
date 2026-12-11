import {
  ANNOUNCEMENT_SOURCES,
  scrapeAllAnnouncements,
  type OperatorScanReport,
} from "@/lib/agents/announcements-agent";
import type { OperatorAnnouncement } from "@/lib/types/announcement";

/**
 * PAYLAŞIMLI CANLI TARAMA ÖNBELLEĞİ
 *
 * İstemci endpoint'i (/api/announcements) ve gece cron'u
 * (/api/cron/scan-announcements) AYNI önbelleği kullanır; cron zorla
 * tazeleyerek gün içindeki kullanıcı isteklerinin hızlı dönmesini sağlar.
 *
 * BAŞARISIZ KAYNAK BACKOFF'U: İstemci dakikada bir yokluyor. Kalıcı olarak
 * erişilemeyen bir kaynağı (ör. bulut IP'lerini reddeden resmî site) her
 * dakikada bir yedek proxy'lerle birlikte denemek 10-16 sn gecikme üretiyor
 * ve resmî siteyi gereksiz yoruyordu. Artık başarısız kaynak 5 dakika
 * boyunca atlanır; durumu yine "doğrulanamadı" olarak RAPORLANIR (gizlenmez).
 */

export interface LiveScanCache {
  at: number;
  snapshots: { operator: string; announcements: OperatorAnnouncement[] }[];
  failures: { operator: string; error: string }[];
  coverage: OperatorScanReport[];
}

/**
 * Canlı tarama önbelleği — dakikalık iptal takibiyle aynı ritim.
 * (Paylaşımlı önbellek: aynı örnekte dakikada en fazla 1 tarama.)
 */
const LIVE_SCAN_TTL_MS = 5 * 60 * 1000;
/** Başarısız kaynağın yeniden denenmeden önce bekleyeceği süre. */
const FAILURE_RETRY_MS = 5 * 60 * 1000;

let liveScanCache: LiveScanCache | null = null;
let inFlight: Promise<LiveScanCache | null> | null = null;
/** operator → yeniden deneme zamanı (ms). */
const retryAtByOperator = new Map<string, number>();
/** operator → en son DENENME zamanı (ms). Atlanan kaynakta eski an korunur. */
const attemptedAtByOperator = new Map<string, number>();

/** Testler için: önbelleği ve backoff durumunu sıfırlar. */
export function __resetLiveScanCache(): void {
  liveScanCache = null;
  inFlight = null;
  retryAtByOperator.clear();
  attemptedAtByOperator.clear();
}

function remainingAttempts(cached: LiveScanCache | null): OperatorScanReport[] {
  if (!cached) return [];
  return cached.coverage.filter((c) => c.status === "FAILED");
}

export function getLiveScan(opts?: { force?: boolean }): Promise<LiveScanCache | null> {
  if (!inFlight) inFlight = runLiveScan(opts).finally(() => { inFlight = null; });
  return inFlight;
}

async function runLiveScan(opts?: { force?: boolean }): Promise<LiveScanCache | null> {
  const now = Date.now();
  if (!opts?.force && liveScanCache && now - liveScanCache.at < LIVE_SCAN_TTL_MS) {
    return liveScanCache;
  }

  const operators = ANNOUNCEMENT_SOURCES.map((s) => s.operator);
  const due = operators.filter(
    (op) => opts?.force || (retryAtByOperator.get(op) ?? 0) <= now
  );

  // Tüm kaynaklar bekleme süresindeyse son sonuç AYNEN döner: damga ileri
  // taşınmaz, "şimdi tarandı" izlenimi verilmez.
  if (due.length === 0) return liveScanCache;

  try {
    const fresh = await scrapeAllAnnouncements({ operators: due });

    const freshCoverage = new Map(fresh.coverage.map((c) => [c.operator, c]));
    const freshSnapshots = new Map(fresh.snapshots.map((s) => [s.operator, s]));
    const freshFailures = new Map(fresh.failures.map((f) => [f.operator, f]));

    const coverage: OperatorScanReport[] = [];
    const snapshots: LiveScanCache["snapshots"] = [];
    const failures: LiveScanCache["failures"] = [];

    for (const op of operators) {
      const report = freshCoverage.get(op);
      if (report) {
        attemptedAtByOperator.set(op, now);
        const checkedAt = new Date(now).toISOString();
        if (report.status === "FAILED") {
          retryAtByOperator.set(op, now + FAILURE_RETRY_MS);
          coverage.push({ ...report, checkedAt });
          const failure = freshFailures.get(op);
          if (failure) failures.push(failure);
        } else {
          retryAtByOperator.delete(op);
          coverage.push({ ...report, checkedAt });
          const snapshot = freshSnapshots.get(op);
          if (snapshot) snapshots.push(snapshot);
        }
        continue;
      }

      // Bu turda atlandı (backoff): son başarısızlık raporu KORUNUR.
      const remembered = remainingAttempts(liveScanCache).find((c) => c.operator === op);
      if (!remembered) continue;
      const attemptedAt = attemptedAtByOperator.get(op);
      coverage.push({
        ...remembered,
        checkedAt: attemptedAt ? new Date(attemptedAt).toISOString() : remembered.checkedAt,
      });
      const failure = liveScanCache?.failures.find((f) => f.operator === op);
      if (failure) failures.push(failure);
    }

    liveScanCache = { at: now, snapshots, failures, coverage };
    return liveScanCache;
  } catch {
    // Tümden başarısız: çağıran taraf snapshot'a düşer
    return null;
  }
}

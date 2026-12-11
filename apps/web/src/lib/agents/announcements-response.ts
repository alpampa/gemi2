import { matchAnnouncementsToTrips } from "@/lib/agents/announcement-trip-matcher";
import type { OperatorScanReport } from "@/lib/agents/announcements-agent";
import type { OperatorHealth } from "@/lib/agents/monitor-types";
import type {
  DisruptionFreshness,
  OperatorAnnouncement,
  TripDisruption,
} from "@/lib/types/announcement";
import { reconcileOperationalEvents } from "@/lib/agents/operational-events";
import { isAnnouncementCurrent } from "@/lib/utils/announcement-filter";
import { hasAnnouncementEvidence, isVerificationFresh } from "@/lib/utils/announcement-evidence";
import { classifyOperationalEffect } from "@/lib/utils/operational-effect";

export type CoverageWithFallback = OperatorScanReport & {
  usedFallback?: boolean;
  checkedAt?: string;
};

/**
 * `/api/announcements` yanıtı için yayına uygun duyuruları ve sefer
 * bozulmalarını (`disruptions`) belirler.
 *
 * KURALLAR (AGENTS.md):
 *  - İptal duyuruları yalnız `SOURCE` tarihli ve bugün (`todayTr`) ya da
 *    geçerli `ongoing` durum akışıysa kabul edilir.
 *  - Tarife değişikliği / ek sefer / hava uyarıları (`EXTRA_SERVICE`,
 *    `SCHEDULE_CHANGE`, `WEATHER`) yalnızca `sourceVerified` ve güncel ise
 *    yayımlanır (böylece `AnnouncementBanner` canlı uyarıları gösterebilir).
 *  - `disruptions`: yalnızca tarama kapsamı `SCANNED` olan (canlı veya
 *    bugün doğrulanmış yerel toplayıcı snapshot'ı) firmaların iptalleri
 *    sefer kartlarını `CANCELLED` işaretler; `FAILED` kaynaklar işaretlemez.
 */
export function buildAnnouncementsPayload(input: {
  rawAnnouncements: readonly OperatorAnnouncement[];
  coverage: readonly CoverageWithFallback[];
  health: readonly OperatorHealth[];
  todayTr: string;
  nowMs?: number;
}): {
  announcements: OperatorAnnouncement[];
  disruptions: TripDisruption[];
} {
  const nowMs = input.nowMs ?? Date.now();
  const healthByOperator = new Map(input.health.map((h) => [h.operator, h]));
  const coverageByOperator = new Map(input.coverage.map((c) => [c.operator, c]));

  const eligible = input.rawAnnouncements.filter((a) => {
    const cov = coverageByOperator.get(a.operator);
    if (!hasAnnouncementEvidence(a) || cov?.status !== "SCANNED" || cov.usedFallback ||
        !isVerificationFresh(cov.checkedAt, nowMs)) return false;
    if (a.publishedAtSource && a.publishedAtSource !== "SOURCE") return false;
    if (!isAnnouncementCurrent(a, nowMs)) return false;

    const text = `${a.title || ""} ${a.body || ""}`.toLocaleLowerCase("tr-TR");
    if (text.includes("bulunmamaktadır") || text.includes("bulunmamaktadir")) {
      return false;
    }

    if (a.type === "CANCELLATION" || a.type === "CANCELLED_TRIPS") {
      const effect = classifyOperationalEffect(`${a.title} ${a.body ?? ""}`);
      if (effect === "RESUMED_SERVICE" || effect === "INFORMATION_ONLY") return false;
      if (!a.ongoing && a.publishedAt !== input.todayTr) return false;
      return (
        text.includes("iptal") ||
        text.includes("yapılamamakta") ||
        text.includes("yapilamamakta") || text.includes("yapılmayacak") || text.includes("durdurul")
      );
    }

    // İptal dışı anlamlı operasyonel duyurular (AnnouncementBanner için)
    if (
      a.type === "EXTRA_SERVICE" ||
      a.type === "SCHEDULE_CHANGE" ||
      a.type === "RESUMED_SERVICE" ||
      a.type === "WEATHER"
    ) {
      return Boolean(a.sourceVerified);
    }

    return false;
  });

  const events = reconcileOperationalEvents({ previous:[], announcements:eligible,
    coverage:input.coverage, nowMs });
  const conflicting = new Set(events.filter(e => e.status === "CONFLICTING_EVIDENCE").flatMap(e => e.evidence.map(s => e.operator+"|"+s.announcementId)));
  const seen = new Set<string>();
  const announcements = eligible.filter(a => {
    if (conflicting.has(a.operator+"|"+a.id)) return false;
    const key = a.operator+"|"+a.publishedAt+"|"+(a.body || a.title).replace(/\s+/g," ").trim();
    if (seen.has(key)) return false;
    seen.add(key); return true;
  }).map(a => ({ ...a, checkedAt:coverageByOperator.get(a.operator)?.checkedAt }));

  const freshnessFor = (operator: string): DisruptionFreshness => {
    const cov = coverageByOperator.get(operator);
    const health = healthByOperator.get(operator);
    if (cov?.usedFallback || health?.status === "UNREACHABLE") return "STALE";
    return "FRESH";
  };

  // Yalnız `SCANNED` durumundaki kaynakların (canlı veya bugün snapshot'tan
  // doğrulanmış) iptal duyuruları sefer kartlarını CANCELLED yapar.
  const scannedOperators = new Set(
    input.coverage.filter((c) => c.status === "SCANNED").map((c) => c.operator),
  );

  const disruptions = matchAnnouncementsToTrips(announcements, { nowMs })
    .filter((d) => d.kind === "CANCELLED" && scannedOperators.has(d.operator))
    .map((d) => ({ ...d, freshness: freshnessFor(d.operator) }));

  return { announcements, disruptions };
}

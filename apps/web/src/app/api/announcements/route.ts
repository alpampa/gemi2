import { NextResponse } from "next/server";
import { getStoredAnnouncementsMeta } from "@/lib/agents/data-snapshot-store";
import { OPERATOR_SCAN_COVERAGE } from "@/lib/agents/announcements-agent";
import { getLiveScan } from "@/lib/agents/live-scan-cache";
import { getMonitorState } from "@/lib/agents/announcement-monitor";
import { buildAnnouncementsPayload, type CoverageWithFallback } from "@/lib/agents/announcements-response";
import { ANNOUNCEMENT_VERIFICATION_MAX_AGE_MS, isVerificationFresh } from "@/lib/utils/announcement-evidence";
import { toTrDate } from "@/lib/utils/istanbul-date";
import type { OperatorAnnouncement } from "@/lib/types/announcement";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const maxDuration = 60;

export async function GET() {
  try {
    let nowMs = Date.now();
    const monitor = await getMonitorState();
    const healthByOperator = new Map(monitor.health.map(h => [h.operator,h]));
    const archiveFresh = (operator: string) => {
      const health = healthByOperator.get(operator);
      return health?.status === "OK" && isVerificationFresh(health.lastCheckedAt,nowMs) && monitor.archives.has(operator);
    };
    const allFresh = OPERATOR_SCAN_COVERAGE.filter(e => e.hasSource).every(e => archiveFresh(e.operator));
    const live = allFresh ? null : await getLiveScan();
    // Tarama yeni bir gerçek kontrol damgası üretir. Değerlendirme saati
    // taramadan önceki anda kalırsa bu geçerli damga yanlışlıkla gelecek sayılır.
    nowMs = Date.now();
    const coverage: CoverageWithFallback[] = [];
    const rawAnnouncements: OperatorAnnouncement[] = [];
    for (const entry of OPERATOR_SCAN_COVERAGE) {
      if (!entry.hasSource) {
        coverage.push({ operator:entry.operator, status:"NO_SOURCE", note:entry.note });
        continue;
      }
      const report = live?.coverage.find(c => c.operator === entry.operator);
      const snapshot = live?.snapshots.find(s => s.operator === entry.operator);
      if (report?.status === "SCANNED" && snapshot && isVerificationFresh(report.checkedAt,nowMs)) {
        coverage.push(report); rawAnnouncements.push(...snapshot.announcements); continue;
      }
      // Bu turdaki hata eski bir başarılı kontrol ile örtülemez.
      if (!report && archiveFresh(entry.operator)) {
        const archive = monitor.archives.get(entry.operator)!;
        const checkedAt = healthByOperator.get(entry.operator)!.lastCheckedAt;
        coverage.push({ operator:entry.operator, status:"SCANNED", url:archive.sourceUrl, checkedAt,
          announcementCount:archive.announcements.length,partial:archive.partial });
        rawAnnouncements.push(...archive.announcements.map(a => ({ ...a, checkedAt })));
        continue;
      }
      coverage.push({ operator:entry.operator, status:"FAILED", url:entry.url, checkedAt:report?.checkedAt,
        error:report?.error ?? "Güncel resmî kontrol sonucu yok; iptal bilgisi doğrulanamadı.",
        note:"Arşiv inceleme için korunur. Erişim hatası iptal yok anlamına gelmez." });
    }
    const { announcements, disruptions } = buildAnnouncementsPayload({ rawAnnouncements, coverage,
      health:monitor.health, todayTr:toTrDate(nowMs), nowMs });
    const storedMeta = getStoredAnnouncementsMeta();
    const age = nowMs-Date.parse(storedMeta.generatedAt ?? "");
    const storedSnapshotAgeMinutes = Number.isFinite(age) && age >= 0 ? Math.floor(age/60_000) : null;
    return NextResponse.json({ generatedAt:new Date(nowMs).toISOString(), announcements, disruptions,
      sourceHealth:monitor.health, recentChanges:monitor.recentChanges.slice(0,50),
      meta:{ announcementCount:announcements.length, disruptionCount:disruptions.length,
        liveScanAt:live ? new Date(live.at).toISOString() : null,
        storedSnapshotGeneratedAt:storedMeta.generatedAt ?? null, storedSnapshotAgeMinutes,
        storedSnapshotStale:!Number.isFinite(age) || age<0 || age>ANNOUNCEMENT_VERIFICATION_MAX_AGE_MS,
        verificationMaxAgeMinutes:ANNOUNCEMENT_VERIFICATION_MAX_AGE_MS/60_000,
        storedSnapshotNote:"Arşiv doğrulama yerine geçmez; yalnız güncel başarılı kaynak kontrolleri yayımlanır.", coverage },
    });
  } catch {
    return NextResponse.json({ error:"Duyuru bilgisi doğrulanamadı." },{ status:503 });
  }
}

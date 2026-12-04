import { NextResponse } from "next/server";
import {
  getStoredAnnouncements,
  getStoredAnnouncementsMeta,
  getStoredSourceVerifications,
  selectTodaySourceAnnouncements,
} from "@/lib/agents/data-snapshot-store";
import { OPERATOR_SCAN_COVERAGE } from "@/lib/agents/announcements-agent";
import { getLiveScan } from "@/lib/agents/live-scan-cache";
import { getMonitorState } from "@/lib/agents/announcement-monitor";
import {
  buildAnnouncementsPayload,
  type CoverageWithFallback,
} from "@/lib/agents/announcements-response";
import { toTrDate } from "@/lib/utils/istanbul-date";
import type { OperatorAnnouncement } from "@/lib/types/announcement";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const maxDuration = 60;

/**
 * Yerel toplayıcının doğrulaması ne kadar süre "geçerli" sayılır?
 *
 * Yerel toplayıcı 15 dakikada bir çalışır; içerik değişmediğinde en geç 45
 * dakikada bir "canlıyım" damgası commit edilir (bkz. collect-announcements.mjs
 * heartbeat seyreltmesi). 120 dakika, 45 dk heartbeat + 15 dk tur + deploy
 * gecikmesinin güvenli üstüdür.
 */
const STORED_VERIFICATION_MAX_AGE_MS = 120 * 60 * 1000;

export async function GET() {
  try {
    const todayTr = toTrDate();
    const monitor = await getMonitorState();
    const archive = monitor.archives;
    const healthByOperator = new Map(monitor.health.map((h) => [h.operator, h]));
    const storedVerificationByOperator = new Map(
      getStoredSourceVerifications().map((v) => [v.operator, v]),
    );

    const isHealthFresh = (operator: string): boolean => {
      const h = healthByOperator.get(operator);
      if (h?.status !== "OK") return false;
      const checked = Date.parse(h.lastCheckedAt);
      return !Number.isNaN(checked) && Date.now() - checked < 2 * 60 * 1000;
    };
    const sourceEntries = OPERATOR_SCAN_COVERAGE.filter((e) => e.hasSource);
    const archiveCoversAll =
      sourceEntries.length > 0 &&
      sourceEntries.every((e) => archive.has(e.operator) && isHealthFresh(e.operator));
    const live = archiveCoversAll ? null : await getLiveScan();

    const storedByOperator = new Map<string, OperatorAnnouncement[]>();
    for (const a of getStoredAnnouncements()) {
      const list = storedByOperator.get(a.operator) ?? [];
      list.push(a);
      storedByOperator.set(a.operator, list);
    }

    const useLive = new Map<string, OperatorAnnouncement[]>();
    for (const s of live?.snapshots ?? []) {
      useLive.set(s.operator, s.announcements);
    }

    const coverage: CoverageWithFallback[] = [];
    const rawAnnouncements: OperatorAnnouncement[] = [];

    for (const entry of OPERATOR_SCAN_COVERAGE) {
      if (!entry.hasSource) {
        coverage.push({ operator: entry.operator, status: "NO_SOURCE", note: entry.note });
        continue;
      }
      const health = healthByOperator.get(entry.operator);
      const archived = archive.get(entry.operator);
      const liveReport = live?.coverage.find((c) => c.operator === entry.operator);
      const liveAnnouncements = useLive.get(entry.operator);

      if (archived && health?.status === "OK" && (!live || isHealthFresh(entry.operator))) {
        coverage.push({
          operator: entry.operator,
          status: "SCANNED",
          url: archived.sourceUrl,
          announcementCount: archived.announcements.length,
          checkedAt: health.lastCheckedAt || archived.fetchedAt,
          note: `Dakikalık izleme arşivi (son doğrulama: ${archived.fetchedAt}).`,
        });
        rawAnnouncements.push(...archived.announcements);
        continue;
      }

      if (liveReport?.status === "SCANNED" && liveAnnouncements) {
        coverage.push({
          ...liveReport,
          checkedAt: liveReport.checkedAt ?? (live ? new Date(live.at).toISOString() : undefined),
        });
        rawAnnouncements.push(...liveAnnouncements);
        continue;
      }

      const fallbackList = archived?.announcements ?? storedByOperator.get(entry.operator);
      const todayVerified = selectTodaySourceAnnouncements(fallbackList, todayTr);
      const liveFailed = !live || liveReport?.status === "FAILED";
      const storedVerification = storedVerificationByOperator.get(entry.operator);

      const storedMs = storedVerification ? Date.parse(storedVerification.fetchedAt) : Number.NaN;
      const storedVerificationUsable =
        storedVerification?.status === "SCANNED" &&
        Number.isFinite(storedMs) &&
        toTrDate(storedMs) === todayTr &&
        Date.now() - storedMs <= STORED_VERIFICATION_MAX_AGE_MS;

      if (liveFailed) {
        const verifiedAt =
          archived?.fetchedAt ?? health?.lastOkAt ?? storedVerification?.fetchedAt;

        if (todayVerified.length > 0) {
          coverage.push({
            operator: entry.operator,
            status: "SCANNED",
            url: archived?.sourceUrl ?? entry.url,
            announcementCount: todayVerified.length,
            usedFallback: true,
            checkedAt: verifiedAt,
            note: `Canlı tarama bu turda yapılamadı; ${verifiedAt ? new Date(verifiedAt).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" }) : "son"} itibarıyla doğrulanmış bugünkü duyurular gösteriliyor.`,
          });
          rawAnnouncements.push(...todayVerified);
          continue;
        }

        if (storedVerificationUsable) {
          coverage.push({
            operator: entry.operator,
            status: "SCANNED",
            url: entry.url,
            announcementCount: 0,
            usedFallback: true,
            checkedAt: storedVerification?.fetchedAt,
            note: `Yerel toplayıcı ${new Date(storedMs).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" })} itibarıyla resmî sayfayı doğruladı; bugün iptal duyurusu yok.`,
          });
          continue;
        }
      }

      if (fallbackList && fallbackList.length > 0) {
        coverage.push({
          operator: entry.operator,
          status: liveReport?.status === "FAILED" ? "FAILED" : "SCANNED",
          url: entry.url,
          error: liveReport?.error,
          announcementCount: fallbackList.length,
          usedFallback: true,
          note: "Canlı tarama bu turda alınamadı; bayat iptal üretilmemesi için geçmiş snapshot iptalleri devre dışı bırakıldı.",
        });
      } else {
        coverage.push(
          liveReport ?? {
            operator: entry.operator,
            status: "SCANNED",
            url: entry.url,
            announcementCount: 0,
            note: "Bugün aktif iptal duyurusu bulunmamaktadır.",
          },
        );
      }
    }

    const { announcements, disruptions } = buildAnnouncementsPayload({
      rawAnnouncements,
      coverage,
      health: monitor.health,
      todayTr,
    });

    const storedMeta = getStoredAnnouncementsMeta();

    const verificationMaxAgeMinutes = STORED_VERIFICATION_MAX_AGE_MS / 60_000;
    const storedSnapshotMs = storedMeta.generatedAt
      ? Date.parse(storedMeta.generatedAt)
      : Number.NaN;
    const storedSnapshotAgeMinutes = Number.isFinite(storedSnapshotMs)
      ? Math.max(0, Math.floor((Date.now() - storedSnapshotMs) / 60_000))
      : null;
    const storedSnapshotStale =
      storedSnapshotAgeMinutes === null ||
      storedSnapshotAgeMinutes > verificationMaxAgeMinutes;

    return NextResponse.json({
      generatedAt: new Date().toISOString(),
      announcements,
      disruptions,
      sourceHealth: monitor.health,
      recentChanges: monitor.recentChanges.slice(0, 50),
      meta: {
        announcementCount: announcements.length,
        disruptionCount: disruptions.length,
        liveScanAt: live ? new Date(live.at).toISOString() : null,
        storedSnapshotGeneratedAt: storedMeta.generatedAt ?? null,
        storedSnapshotAgeMinutes,
        storedSnapshotStale,
        verificationMaxAgeMinutes,
        storedSnapshotNote: storedSnapshotStale
          ? "Duyuru snapshot doğrulaması 120 dakikayı aştı; iptal bilgisi eksik olabilir."
          : "Duyuru snapshot doğrulaması 120 dakika penceresi içinde.",
        coverage,
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Duyuru verisi okunamadı";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

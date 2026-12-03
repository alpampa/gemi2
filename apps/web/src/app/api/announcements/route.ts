import { NextResponse } from "next/server";
import {
  getStoredAnnouncements,
  getStoredAnnouncementsMeta,
  getStoredSourceVerifications,
  selectTodaySourceAnnouncements,
} from "@/lib/agents/data-snapshot-store";
import { OPERATOR_SCAN_COVERAGE, type OperatorScanReport } from "@/lib/agents/announcements-agent";
import { getLiveScan } from "@/lib/agents/live-scan-cache";
import { matchAnnouncementsToTrips } from "@/lib/agents/announcement-trip-matcher";
import { getMonitorState } from "@/lib/agents/announcement-monitor";
import { isAnnouncementCurrent } from "@/lib/utils/announcement-filter";
import { toTrDate } from "@/lib/utils/istanbul-date";
import type {
  DisruptionFreshness,
  OperatorAnnouncement,
} from "@/lib/types/announcement";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const maxDuration = 60;

/**
 * Yerel toplayıcının doğrulaması ne kadar süre "geçerli" sayılır?
 *
 * Yerel toplayıcı 15 dakikada bir çalışır; içerik değişmediğinde en geç 45
 * dakikada bir "canlıyım" damgası commit edilir (bkz. collect-announcements.mjs
 * heartbeat seyreltmesi). 120 dakika, 45 dk heartbeat + 15 dk tur + deploy
 * gecikmesinin güvenli üstüdür: geçici bir ağ/deploy sorunu veriyi
 * "doğrulanamadı"ya düşürmez, ama toplayıcı gerçekten durduysa eski damga
 * güncelmiş gibi sunulmaz.
 */
const STORED_VERIFICATION_MAX_AGE_MS = 120 * 60 * 1000;

export async function GET() {
  try {
    const todayTr = toTrDate();
    const monitor = await getMonitorState();
    const archive = monitor.archives;
    const healthByOperator = new Map(monitor.health.map((h) => [h.operator, h]));
    const storedVerificationByOperator = new Map(
      getStoredSourceVerifications().map((v) => [v.operator, v])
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

    const coverage: (OperatorScanReport & { usedFallback?: boolean; checkedAt?: string })[] = [];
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

      /**
       * ARŞİV KURTARMASI (neden var):
       * Canlı tarama başarısız olduğunda (ör. Şehir Hatları sayfası veri
       * merkezi IP'lerine Cloudflare bot doğrulaması gösteriyor) elimizdeki
       * BUGÜN tarihli, kaynaktan doğrulanmış duyurular yok sayılıyordu.
       * Sonuç: doğru veri arşivde dururken arayüz "doğrulanamadı" diyordu.
       *
       * KURAL KORUNUR: yalnız `publishedAt === todayTr` ve kaynak tarihli
       * (`SOURCE`) kayıtlar kullanılır. Dünün iptali asla "bugün" sayılmaz;
       * bu yüzden arşiv kurtarması yarın kendiliğinden devre dışı kalır.
       */
      const todayVerified = selectTodaySourceAnnouncements(fallbackList, todayTr);
      const liveFailed = !live || liveReport?.status === "FAILED";
      const storedVerification = storedVerificationByOperator.get(entry.operator);

      /**
       * Yerel toplayıcı doğrulaması "kullanılabilir" mi?
       * Yalnız başarıyla taranmış (SCANNED), BUGÜN tarihli ve son 90 dakika
       * içinde alınmış damga güvenilir sayılır. Eski/başarısız damga ile
       * "iptal yok" denmez.
       */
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

        /**
         * "BUGÜN İPTAL YOK" DA BİR BİLGİDİR.
         *
         * NEDEN: canlı tarama engellenince kaynak FAILED görünüyordu; bu,
         * iptal duyurusu olmayan bir günde kullanıcıya yanlışlıkla "bilgi
         * eksik olabilir" dedirtiyordu. Yerel toplayıcı resmî sayfayı az önce
         * başarıyla okuduysa "bugün iptal duyurusu yok" sonucu doğrulanmış
         * sayılır. Damga eskiyse bu yol KULLANILMAZ (bayat veri güncel
         * gösterilmez).
         */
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
          }
        );
      }
    }

    // KESİN KURAL: Yalnızca BUGÜNÜN (todayTr) resmî kaynak tarihli (publishedAtSource === "SOURCE")
    // ve gerçekten iptal bildiren duyurular kabul edilir.
    //
    // İSTİSNA — `ongoing` (süregelen durum): hat bazında CANLI DURUM yayımlayan
    // kaynaklar (Mavi Marmara feed.json) bir olay değil durum bildirir. Kaynak
    // hâlâ `cancelled` diyorsa bilgi geçerlidir; "bugün damgası yok" diye
    // gizlemek firmanın açıkça yazdığı iptali yok saymak olur. Bayatlık sınırı
    // `isAnnouncementCurrent` içinde (ONGOING_STATUS_MAX_AGE_DAYS) uygulanır.
    const announcements = rawAnnouncements.filter((a) => {
      if (!a.ongoing && a.publishedAt !== todayTr) return false;
      if (a.publishedAtSource && a.publishedAtSource !== "SOURCE") return false;
      if (!isAnnouncementCurrent(a)) return false;
      if (a.type !== "CANCELLATION" && a.type !== "CANCELLED_TRIPS") return false;
      const text = `${a.title || ""} ${a.body || ""}`.toLocaleLowerCase("tr-TR");
      if (text.includes("bulunmamaktadır") || text.includes("bulunmamaktadir")) return false;
      return text.includes("iptal") || text.includes("yapılamamakta") || text.includes("yapilamamakta");
    });

    const fallbackOperators = new Set(
      coverage.filter((c) => c.usedFallback).map((c) => c.operator)
    );
    const freshnessFor = (operator: string): DisruptionFreshness => {
      const health = healthByOperator.get(operator);
      if (fallbackOperators.has(operator) || health?.status === "UNREACHABLE") return "STALE";
      if (health?.status === "OK") return "FRESH";
      return "FRESH";
    };

    const disruptions = matchAnnouncementsToTrips(announcements)
      .filter((d) => d.kind === "CANCELLED" && !fallbackOperators.has(d.operator))
      .map((d) => ({ ...d, freshness: freshnessFor(d.operator) }));

    const storedMeta = getStoredAnnouncementsMeta();

    /**
     * BAYATLIK DAMGASI (kullanıcıya görünür).
     *
     * Snapshot'ın `generatedAt` damgası, yerel toplayıcının resmî kaynakları
     * en son başarıyla okuduğu andır. 120 dakikayı aşan damga "güncel" kabul
     * edilmez; arayüz bunu kırmızı uyarıyla gösterir. Damga hiç yoksa yaş
     * uydurulmaz (`null`) ve `stale: true` kalır — "bilinmiyor" dürüst sonuçtur.
     */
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

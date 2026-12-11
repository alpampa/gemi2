"use client";

import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Clock,
  ExternalLink,
  Info,
  Ship,
} from "lucide-react";
import { useAnnouncements } from "@/hooks/useAnnouncements";
import { OperatorLogo } from "@/components/ui/OperatorLogo";
import { useAnnouncementStore } from "@/store/useAnnouncementStore";
import { buildCancellationBulletin } from "@/lib/utils/announcement-bulletin";
import { selectUnverifiedSources } from "@/lib/utils/announcement-source-status";
import { isVerificationFresh } from "@/lib/utils/announcement-evidence";
import {
  buildOperatorCancellationRows,
  cancellationReasonOf,
  findAlternativeTrips,
  type CancellationEffect,
} from "@/lib/utils/cancellation-analysis";
import type { ScheduleCardDto } from "@/lib/types/schedule";

interface OperatorCancellationDetailProps {
  operator: string;
  shortName?: string;
  schedules: ScheduleCardDto[];
}

const CHECK_TIME_FORMATTER = new Intl.DateTimeFormat("tr-TR", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "Europe/Istanbul",
});

function effectTitle(effect: CancellationEffect): string {
  switch (effect.kind) {
    case "STOP_SKIP":
      return "Uğrak iptali";
    case "FULL_TRIP":
      return "Sefer iptali";
    case "TIME_RANGE":
      return "Saat aralığında iptal";
    case "ROUTE_CHANGE":
      return "Güzergâh değişikliği";
    default:
      return "Hat düzeyinde iptal";
  }
}

/**
 * UYGULAMA İÇİ FİRMA İPTAL DETAYI
 *
 * Ana ekrandaki firma satırına tıklanınca açılır. Kaynak metni birebir
 * gösterilir; uğrak iptali ile tam sefer iptali ayrı bölümlerdedir. Belirsiz
 * maddeler "kesin iptal" gibi sunulmaz. Kaynağa erişilemiyorsa sayfa bunu
 * söyler, "iptal yok" demez.
 */
export function OperatorCancellationDetail({
  operator,
  shortName,
  schedules,
}: OperatorCancellationDetailProps) {
  const { loading, loadedAt } = useAnnouncements();
  const announcements = useAnnouncementStore((s) => s.announcements);
  const disruptions = useAnnouncementStore((s) => s.disruptions);
  const coverage = useAnnouncementStore((s) => s.coverage);

  const operatorAnnouncements = announcements.filter((a) => a.operator === operator);

  const scheduleById = new Map(schedules.map((s) => [s.id, s]));

  const cancelledTrips = disruptions
    .filter((d) => d.kind === "CANCELLED")
    .filter((d) => (d.confidence ?? "CONFIRMED") === "CONFIRMED")
    .map((d) => {
      const schedule = scheduleById.get(d.tripId);
      if (!schedule || schedule.operator !== operator) return null;
      return {
        tripId: schedule.id,
        operator,
        departureTime: schedule.departureTime,
        origin: schedule.origin,
        destination: schedule.destination,
      };
    })
    .filter((t): t is NonNullable<typeof t> => t !== null)
    .sort((a, b) => a.departureTime.localeCompare(b.departureTime));

  const unverified = selectUnverifiedSources(coverage).filter(
    (s) => s.operator === operator
  );

  const row = buildOperatorCancellationRows({
    announcements: operatorAnnouncements,
    cancelledTrips,
    unverified,
  }).find((r) => r.operator === operator);

  const effects = row?.effects ?? [];
  const confirmed = effects.filter((e) => e.confidence === "CONFIRMED");
  const uncertain = effects.filter((e) => e.confidence === "UNCERTAIN");
  const stopSkips = confirmed.filter((e) => e.kind === "STOP_SKIP");
  const lineEffects = confirmed.filter((e) => e.kind !== "STOP_SKIP");

  const alternatives = findAlternativeTrips({ cancelled: cancelledTrips, schedules });

  const reason = cancellationReasonOf(operatorAnnouncements);
  const bulletin =
    operatorAnnouncements.length > 0
      ? buildCancellationBulletin(operatorAnnouncements[0])
      : null;
  const sourceUrl = operatorAnnouncements[0]?.sourceUrl;
  const publishedAt = operatorAnnouncements[0]?.publishedAt;
  const sourceCoverage = coverage.find(c => c.operator === operator);
  const sourceFresh = sourceCoverage?.status === "SCANNED" && !sourceCoverage.partial && isVerificationFresh(sourceCoverage.checkedAt);
  const unverifiedInfo = unverified[0] ?? (!sourceFresh ? { operator,reason:"Güncel resmî kontrol sonucu yok; iptal bilgisi doğrulanamadı.",checkedAt:sourceCoverage?.checkedAt } : undefined);
  const checkedAt = operatorAnnouncements[0]?.checkedAt ?? unverifiedInfo?.checkedAt ?? sourceCoverage?.checkedAt;
  const checkedLabel = checkedAt && Number.isFinite(Date.parse(checkedAt))
    ? CHECK_TIME_FORMATTER.format(new Date(checkedAt))
    : null;

  const hasAny = cancelledTrips.length > 0 || confirmed.length > 0;
  const isInitialLoading = loading && !loadedAt;

  return (
    <main className="flex-1 px-3 pt-2 pb-28">
      <Link
        href="/"
        className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-400 hover:text-blue-300 transition-colors min-h-9"
      >
        <ArrowLeft size={14} aria-hidden />
        <span>Sefer listesine dön</span>
      </Link>

      <header className="mt-2 flex items-center gap-2 min-w-0">
        <OperatorLogo operator={operator} size="md" showName={false} />
        <div className="min-w-0">
          <h1 className="text-base font-black text-white leading-tight truncate">
            {shortName ?? operator}
          </h1>
          <p className="text-[11px] font-semibold text-slate-400">
            İptal duyuruları
            {bulletin ? ` · ${bulletin.dateLong}` : ""}
          </p>
        </div>
      </header>

      {isInitialLoading ? (
        <div className="mt-3 space-y-2" aria-busy="true" aria-live="polite">
          <div className="h-16 rounded-xl bg-slate-800/60 animate-pulse" />
          <div className="h-24 rounded-xl bg-slate-800/40 animate-pulse" />
          <p className="text-[11px] text-slate-400 font-semibold">Duyurular yükleniyor…</p>
        </div>
      ) : (
        <>
          {/* Kaynak doğrulanamadı: "iptal yok" denmez */}
          {unverifiedInfo && (
            <div className="mt-3 rounded-xl border border-amber-500/40 bg-amber-950/30 px-3 py-2">
              <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-amber-300">
                <AlertTriangle size={12} aria-hidden />
                Kaynak doğrulanamadı
              </div>
              <p className="mt-1 text-[11.5px] leading-snug font-semibold text-amber-100/90">
                {unverifiedInfo.reason}
                {checkedLabel ? ` Son deneme: ${checkedLabel}.` : ""}
              </p>
              <p className="mt-1 text-[10px] leading-snug text-amber-200/80">
                Bu nedenle firmanın iptal duyurusu olmadığı söylenemez; bilgi eksik olabilir.
              </p>
            </div>
          )}

          {!hasAny && !unverifiedInfo && !isInitialLoading && (
            <div className="mt-3 rounded-xl border border-slate-700 bg-slate-900/60 px-3 py-3">
              <p className="flex items-center gap-1.5 text-[12px] font-bold text-slate-200">
                <CheckCircle2 size={14} className="text-emerald-400 shrink-0" aria-hidden />
                Bugün için doğrulanmış iptal duyurusu yok.
              </p>
              <p className="mt-1 text-[10.5px] leading-snug text-slate-400 font-semibold">
                İzlenen resmî kanallar kontrol edildi{checkedLabel ? ` (${checkedLabel})` : ""}.
                Bu sonuç seferin kesin yapılacağını garanti etmez.
              </p>
            </div>
          )}

          {reason && (
            <p className="mt-3 rounded-xl border border-rose-900/60 bg-rose-950/25 px-3 py-2 text-[11.5px] leading-snug font-semibold text-rose-100/90">
              <span className="text-[10px] font-black uppercase tracking-wider text-rose-300 block mb-0.5">
                Sebep
              </span>
              {reason}
            </p>
          )}

          {/* 1. Tam sefer iptalleri (tarifede karşılığı olan) */}
          {cancelledTrips.length > 0 && (
            <section className="mt-3" aria-label="İptal edilen seferler">
              <h2 className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-rose-300">
                <Ship size={12} aria-hidden />
                İptal edilen seferler
              </h2>
              <ul className="mt-1.5 space-y-1.5">
                {cancelledTrips.map((trip) => {
                  const alts = alternatives.filter(
                    (a) => a.origin === trip.origin && a.destination === trip.destination
                  );
                  return (
                    <li
                      key={trip.tripId}
                      className="rounded-xl border border-rose-900/60 bg-slate-900/70 px-2.5 py-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-[13px] font-black text-white">
                          {trip.departureTime}
                        </span>
                        <span className="text-[11.5px] font-bold text-slate-200 truncate">
                          {trip.origin} → {trip.destination}
                        </span>
                        <span className="ml-auto text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 shrink-0">
                          İptal
                        </span>
                      </div>
                      {alts.length > 0 && (
                        <div className="mt-1.5 border-t border-slate-700/70 pt-1.5">
                          <span className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
                            Alternatif
                          </span>
                          <ul className="mt-1 space-y-0.5">
                            {alts.map((alt) => (
                              <li
                                key={alt.tripId}
                                className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-300"
                              >
                                <ArrowRight size={10} aria-hidden />
                                <span className="font-mono font-black">{alt.departureTime}</span>
                                <span className="text-slate-300">
                                  {alt.origin} → {alt.destination}
                                </span>
                                <span className="text-slate-400">
                                  ({alt.waitMinutes} dk sonra)
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {/* 2. Uğrak iptalleri — sefer çalışır */}
          {stopSkips.length > 0 && (
            <section className="mt-3" aria-label="Uğrak iptalleri">
              <h2 className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-amber-300">
                <Info size={12} aria-hidden />
                Uğrak iptalleri (sefer iptal değil)
              </h2>
              <ul className="mt-1.5 space-y-1.5">
                {stopSkips.map((effect, idx) => (
                  <li
                    key={`stop-${idx}`}
                    className="rounded-xl border border-amber-800/60 bg-slate-900/70 px-2.5 py-2"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      {effect.skippedStops.map((stop) => (
                        <span
                          key={stop}
                          className="text-[11px] font-black px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200"
                        >
                          {stop}
                        </span>
                      ))}
                      {effect.routeText && (
                        <span className="text-[11px] font-semibold text-slate-300">
                          {effect.routeText}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-[10.5px] leading-snug text-slate-400 font-semibold">
                      Sefer yapılır; yalnızca bu iskele uğraması gerçekleşmez.
                    </p>
                    <p className="mt-0.5 text-[10px] leading-snug text-slate-400">
                      Kaynak: {effect.text}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* 3. Hat / saat / güzergâh maddeleri */}
          {lineEffects.length > 0 && (
            <section className="mt-3" aria-label="Diğer iptal maddeleri">
              <h2 className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                Duyurudaki diğer maddeler
              </h2>
              <ul className="mt-1.5 space-y-1.5">
                {lineEffects.map((effect, idx) => (
                  <li
                    key={`line-${idx}`}
                    className="rounded-xl border border-slate-700 bg-slate-900/60 px-2.5 py-2"
                  >
                    <div className="flex items-start gap-1.5">
                      <span className="text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-700 text-slate-200 shrink-0">
                        {effectTitle(effect)}
                      </span>
                      <span className="text-[11.5px] font-semibold text-slate-200 leading-snug min-w-0">
                        {effect.text}
                      </span>
                    </div>
                    {effect.times.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {effect.times.map((t) => (
                          <span
                            key={t}
                            className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-800 text-rose-300"
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* 4. Belirsiz maddeler — kesin iptal gibi sunulmaz */}
          {uncertain.length > 0 && (
            <section className="mt-3" aria-label="İncelenen maddeler">
              <h2 className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-slate-400">
                <Clock size={12} aria-hidden />
                İnceleniyor
              </h2>
              <ul className="mt-1.5 space-y-1">
                {uncertain.map((effect, idx) => (
                  <li
                    key={`uncertain-${idx}`}
                    className="text-[10.5px] leading-snug text-slate-400 font-semibold"
                  >
                    “{effect.text}” — hangi sefer/iskele olduğu duyurudan kesinleşmedi.
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* 5. Kaynak */}
          <footer className="mt-4 space-y-1.5">
            {publishedAt && (
              <p className="flex items-center gap-1.5 text-[10px] font-semibold text-slate-400">
                <CalendarDays size={11} aria-hidden />
                Duyuru tarihi: {publishedAt}
              </p>
            )}
            {sourceUrl && (
              <a
                href={sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[10px] font-bold text-blue-300 underline underline-offset-2 min-h-8"
              >
                Resmî duyuru sayfası
                <ExternalLink size={9} aria-hidden />
              </a>
            )}
            <p className="text-[10px] leading-snug text-slate-400 font-semibold">
              Metinler firmanın resmî duyuru sayfasından birebir alınmıştır. Uygulama iptal
              bilgisi üretmez; yalnızca doğrulanmış kaynağı gösterir.
            </p>
          </footer>
        </>
      )}
    </main>
  );
}

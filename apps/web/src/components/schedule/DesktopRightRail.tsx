"use client";

import { Wind, Waves, ShieldCheck, AlertTriangle, HelpCircle, Sparkles } from "lucide-react";
import { OperatorLogo } from "@/components/ui/OperatorLogo";
import { getOperatorRecord } from "@/lib/data/operator-registry";
import type { OperatorCoverageOverview, OperatorHealthKind } from "@/lib/utils/announcement-source-status";
import type { MarineWeatherStatus } from "@/lib/services/marine-weather";
import type { SponsoredAdOffer } from "@/lib/data/sponsored-ads";
import { SponsoredTripRow } from "@/components/schedule/SponsoredTripRow";
import { AdSlot } from "@/components/commercial/AdSlot";
import { usePreferencesStore } from "@/store/usePreferencesStore";

interface DesktopRightRailContentProps {
  coverageOverview: OperatorCoverageOverview;
  marineWeather?: MarineWeatherStatus | null;
  activeSponsoredAd?: SponsoredAdOffer | null;
  onOpenWeather?: () => void;
}

const HEALTH_BADGE: Record<
  OperatorHealthKind,
  { label: string; className: string }
> = {
  CANCELLED: {
    label: "İptal var",
    className: "bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25",
  },
  UNVERIFIED: {
    label: "Doğrulanamadı",
    className: "bg-amber-500/12 text-amber-800 dark:text-amber-300 border-amber-500/25",
  },
  NO_SOURCE: {
    label: "Akış yok",
    className: "bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700",
  },
  NORMAL: {
    label: "Normal",
    className: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25",
  },
};

const HAS_ADSENSE = Boolean(process.env.NEXT_PUBLIC_ADSENSE_CLIENT);

/**
 * Masaüstü sağ yardımcı paneli (Master-Detail Swiss Dashboard).
 * - Tüm 6 operatörün iptal/kaynak kapsama özetini tek yerde dürüstçe sunar.
 * - Canlı deniz & rüzgar durumunu özetler.
 * - Pro aktif değilse en alt blokta native sponsor / AdSense alanı taşır.
 */
export function DesktopRightRailContent({
  coverageOverview,
  marineWeather,
  activeSponsoredAd,
  onOpenWeather,
}: DesktopRightRailContentProps) {
  const { proUnlocked } = usePreferencesStore();
  const hasWeatherRisk = Boolean(marineWeather?.isFerryDisruptionRisk);

  return (
    <div className="hidden pointer-fine:lg:flex pointer-fine:lg:flex-col gap-3">
      {/* 1. Tüm Operatörler Kapsama & Doğrulama Özeti */}
      <section
        aria-label="Operatör tarama ve iptal kapsamı"
        className="rounded-2xl border border-slate-200/90 dark:border-slate-800/90 bg-white/90 dark:bg-slate-900/75 p-3.5 shadow-xs space-y-2.5"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <ShieldCheck size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
            <h2 className="text-xs font-bold tracking-tight text-slate-900 dark:text-white">
              Operatör İptal Taraması
            </h2>
          </div>
          <span className="text-[10.5px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
            {coverageOverview.total} firma
          </span>
        </div>

        <ul className="space-y-1.5">
          {coverageOverview.items.map((item) => {
            const record = getOperatorRecord(item.operator);
            const badge = HEALTH_BADGE[item.kind];
            const hasStaleNote = item.kind === "NORMAL" && Boolean(item.note?.includes("gün önce"));

            return (
              <li
                key={item.operator}
                title={item.note}
                className="flex items-center justify-between gap-2 py-1 border-b last:border-b-0 border-slate-100 dark:border-slate-800/80"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <OperatorLogo
                    operator={record?.name ?? item.operator}
                    size="sm"
                    variant="emblem"
                    showName
                  />
                  {hasStaleNote && (
                    <span
                      title={item.note}
                      className="text-amber-600 dark:text-amber-400 shrink-0"
                      aria-label={item.note}
                    >
                      <HelpCircle size={12} aria-hidden="true" />
                    </span>
                  )}
                </div>
                <span
                  className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border shrink-0 whitespace-nowrap ${badge.className}`}
                >
                  {badge.label}
                </span>
              </li>
            );
          })}
        </ul>

        <p className="text-[10px] leading-snug text-slate-600 dark:text-slate-300 pt-0.5">
          Kaynak akışı olmayan firmalar (ör. Prens Tur) veya güncel olmayan akışlar tahmini &ldquo;normal&rdquo; sayılmaz; yalnızca doğrulanan veriler gösterilir.
        </p>
      </section>

      {/* 2. Deniz & Hava Durumu Özeti */}
      {marineWeather && (
        <section
          aria-label="İstanbul Boğazı deniz ve rüzgar durumu"
          className={`rounded-2xl border p-3.5 shadow-xs space-y-2.5 ${
            hasWeatherRisk
              ? "border-amber-300 dark:border-amber-500/40 bg-amber-50/75 dark:bg-amber-950/25"
              : "border-slate-200/90 dark:border-slate-800/90 bg-white/90 dark:bg-slate-900/75"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              {hasWeatherRisk ? (
                <AlertTriangle size={14} className="text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
              ) : (
                <Wind size={14} className="text-cyan-600 dark:text-cyan-400 shrink-0" aria-hidden="true" />
              )}
              <h2 className="text-xs font-bold tracking-tight text-slate-900 dark:text-white truncate">
                Deniz & Rüzgar
              </h2>
            </div>
            <span className="text-xs font-mono font-bold text-slate-900 dark:text-white tabular-nums">
              {Math.round(marineWeather.temperature)}°C
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <div className="rounded-xl bg-slate-100/80 dark:bg-slate-950/60 px-2.5 py-2 border border-slate-200/70 dark:border-slate-800/80">
              <span className="block text-[9.5px] font-semibold text-slate-600 dark:text-slate-300">Rüzgar</span>
              <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                {Math.round(marineWeather.windSpeedKnots)} kt
              </span>
              <span className="block text-[10px] text-slate-700 dark:text-slate-300 truncate">
                {marineWeather.windName}
              </span>
            </div>

            <div className="rounded-xl bg-slate-100/80 dark:bg-slate-950/60 px-2.5 py-2 border border-slate-200/70 dark:border-slate-800/80">
              <span className="block text-[9.5px] font-semibold text-slate-600 dark:text-slate-300">Görüş / Dalga</span>
              <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums inline-flex items-center gap-1">
                <Waves size={11} className="text-cyan-600 dark:text-cyan-400 shrink-0" aria-hidden="true" />
                {marineWeather.waveHeightM != null ? `${marineWeather.waveHeightM.toFixed(1)} m` : `${marineWeather.visibilityKm} km`}
              </span>
              <span className="block text-[10px] text-slate-700 dark:text-slate-300 truncate">
                {marineWeather.seaTemperatureC != null ? `Deniz ${Math.round(marineWeather.seaTemperatureC)}°C` : marineWeather.alertTitle}
              </span>
            </div>
          </div>

          {onOpenWeather && (
            <button
              type="button"
              onClick={onOpenWeather}
              className="w-full min-h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
            >
              Detaylı Deniz Raporu →
            </button>
          )}
        </section>
      )}

      {/* 3. Sponsorlu Öneri / AdSense Alanı (Sağ panel altı — ilk seferleri asla bölmez, Pro ile gizlenir) */}
      {!proUnlocked && (activeSponsoredAd || HAS_ADSENSE) && (
        <aside
          aria-label="Sponsorlu öneri"
          className="rounded-2xl border border-slate-200/90 dark:border-slate-800/90 bg-white/90 dark:bg-slate-900/75 p-3 shadow-xs space-y-2"
        >
          <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
            <Sparkles size={11} className="text-amber-500" aria-hidden="true" />
            <span>Sponsorlu / Yerel Öneri</span>
          </div>
          {activeSponsoredAd && <SponsoredTripRow ad={activeSponsoredAd} isCompact />}
          <AdSlot slotId="sefer-listesi-rail" />
        </aside>
      )}
    </div>
  );
}

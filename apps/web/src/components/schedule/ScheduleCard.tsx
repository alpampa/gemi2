"use client";

import { useState } from "react";
import { Ship, Moon, Ban, Siren, Timer, AlertTriangle, Calendar } from "lucide-react";
import { VesselHeritageModal } from "@/components/vessel/VesselHeritageModal";
import { MarineAisRadarModal } from "@/components/map/MarineAisRadarModal";
import { OperatorLogo } from "@/components/ui/OperatorLogo";
import { resolveDynamicTrip, isTripCancelled, DynamicTripResolution } from "@/lib/utils/dynamic-trip";
import { formatRemainingShort } from "@/lib/utils/istanbul-time";
import { useAlarmStore } from "@/store/useAlarmStore";
import { useFavoritesStore } from "@/store/useFavoritesStore";
import { useLanguageStore } from "@/store/useLanguageStore";
import { requestNotificationPermission } from "@/lib/utils/sound";
import { getPierTransit } from "@/lib/data/pier-transit-connections";
import { useActiveVoyageStore } from "@/store/useActiveVoyageStore";
import { getReportedVesselName } from "@/lib/utils/vessel-info";
import { triggerHaptic } from "@/lib/utils/haptics";
import { TransitRouteSchematic } from "@/components/schedule/TransitRouteSchematic";
import { ScheduleCardActions } from "@/components/schedule/card/ScheduleCardActions";
import { TripStatusBadge } from "@/components/schedule/card/TripStatusBadge";
import type { ScheduleCardDto, TripStatus } from "@/lib/types/schedule";

// Geriye dönük uyumluluk: eski import yolları çalışmaya devam eder.
export { TripStatusBadge };

export interface ScheduleCardProps {
  id: string;
  origin: string;
  destination: string;
  operator: string;
  routeTitle: string;
  departureTime: string;
  departureTime12: string;
  status: TripStatus;
  targetTimeIso?: string;
  serverTimeIso?: string;
  /** Paylaşılan transit saati damgası (useTransitClock) — render'da impure Date.now() çağrılmamalı */
  nowMs: number;
  delayText?: string;
  cancellationVerified?: boolean;
  previousCancellationAt?: string;
  previousCancellationSource?: string;
  serviceDate?: string;
  validityKind?: "SOURCE_DATE" | "SOURCE_PERIOD" | "CHECKED_DAY";
  sourceUrl?: string;
  verifiedAt?: string;
  vessel?: string;
  platform: string;
  platformSource?: "official" | "unknown";
  price: string;
  priceSource?: "official-operator" | "official-fare-table" | "unknown";
  progress: number;
  stops?: { name: string; time: string }[];
  /** Kaynakta durak listesi vardı ama saat sırası tutarsızdı; yayımlanmadı. */
  stopsUnverified?: boolean;
  arrivalTime?: string;
  derivedArrivalTime?: string;
  arrivalSource?: "official" | "derived" | "unknown";
  isContinuous?: boolean;
  continuousUntil?: string;
  /** Resmî kaynakta yazılı sıklık metni (örn. "10 dakikada bir"). */
  serviceFrequencyLabel?: string;
  /** Resmî tarifede yazılı hizmet notu (örn. "hafta içi yalnızca Cuma günleri"). */
  serviceNote?: string;
  onClick?: () => void;
  isCompact?: boolean;
  isFeaturedHero?: boolean;
  highlightStopName?: string;
  onSelectHop?: (schedule: ScheduleCardDto) => void;
  /** Tüm gün görünümü veya farklı gün tipi (Hafta İçi / Cumartesi / Pazar) önizlemesi */
  isTimetablePreview?: boolean;
  /** Farklı gün tipi seçildiğinde gösterilecek etiket (ör. "Cumartesi Tarifesi") */
  dayPreviewLabel?: string;
  userSelectedOrigin?: string;
  userSelectedDestination?: string;
}

export function ScheduleCard(props: ScheduleCardProps) {
  const { isAlarmSet, toggleAlarm } = useAlarmStore();
  const { isFavorite, toggleFavorite } = useFavoritesStore();
  const { t } = useLanguageStore();
  // Hook'lar erken return'den ÖNCE çağrılmalı (React hook sırası kuralı)
  const { setActiveVoyage } = useActiveVoyageStore();
  const [isHeroHeritageOpen, setIsHeroHeritageOpen] = useState(false);
  const [isHeroRadarOpen, setIsHeroRadarOpen] = useState(false);

  const hasAlarm = isAlarmSet(props.id);
  const routeKey = `${props.origin} → ${props.destination}`;
  const isFav = isFavorite(routeKey);

  const accurateNow = props.nowMs;
  const isOtherDayPreview = Boolean(props.dayPreviewLabel);

  // Kullanıcının özel olarak seçtiği kalkış iskelesi (ör. Bostancı -> Büyükada filtresinde Bostancı)
  const pinnedOrigin = props.userSelectedOrigin && props.userSelectedOrigin !== "ALL" ? props.userSelectedOrigin : undefined;
  const pinnedDest = props.userSelectedDestination && props.userSelectedDestination !== "ALL" ? props.userSelectedDestination : undefined;

  const rawDynState: DynamicTripResolution = resolveDynamicTrip(
    props.origin,
    props.destination,
    props.departureTime,
    props.targetTimeIso || new Date().toISOString(),
    props.stops,
    props.arrivalTime ?? props.derivedArrivalTime,
    accurateNow,
    props.serverTimeIso,
    props.isContinuous ? props.continuousUntil : undefined,
    props.serviceDate
  );

  // Eğer kullanıcı başka bir günün tarifesini (ör. Cumartesi veya Pazar) inceliyorsa,
  // o seferi "Hareket Etti" veya "6 dk kaldı" gibi canlı göstermek yanıltıcı olur.
  const dynState: DynamicTripResolution = isOtherDayPreview
    ? {
        ...rawDynState,
        currentOrigin: props.origin,
        destination: props.destination,
        currentDepartureTime: props.departureTime,
        status: "ON_TIME",
        countdown: null,
        minutesUntilDeparture: null,
        isDeparted: false,
        isExpired: false,
        underway: null,
        boardingDeadline: null,
      }
    : rawDynState;
  if (!isOtherDayPreview && (props.status === "CANCELLED" || props.previousCancellationAt)) {
    dynState.currentOrigin = props.origin; dynState.destination = props.destination;
    dynState.currentDepartureTime = props.departureTime; dynState.status = props.status;
    dynState.countdown = null; dynState.underway = null;
  }

  // KULLANICI ROTA SABİTLEMESİ (29 EKİM 2026 MOBİL UX DÜZELTMESİ):
  // Kullanıcı özel olarak "Bostancı -> Büyükada" seçtiyse, kart başlığında kullanıcının seçtiği biniş iskelesi (Bostancı)
  // ve o iskeleden kalkış saati gösterilir; gemi ara durakta (Heybeliada) ise alt satırda "Şu an Heybeliada durağında" rozeti gösterilir.
  if (pinnedOrigin && dynState.currentOrigin.trim() !== pinnedOrigin.trim()) {
    const matchingWp = dynState.waypoints.find((w) => w.name.trim() === pinnedOrigin.trim());
    if (matchingWp) {
      dynState.currentOrigin = matchingWp.name;
      dynState.currentDepartureTime = matchingWp.time;
    }
  }
  if (pinnedDest && dynState.destination.trim() !== pinnedDest.trim()) {
    const matchingDestWp = dynState.waypoints.find((w) => w.name.trim() === pinnedDest.trim());
    if (matchingDestWp) {
      dynState.destination = matchingDestWp.name;
    }
  }

  // KULLANICI KURALI & SIFIR TOLERANS (SIFIR HALÜSİNASYON / MÜKERRER ENGELİ):
  // 1. Süresi dolan seferler normal canlı modda render edilmez (ancak Tüm Gün / Gün Tipi önizlemesinde gösterilir).
  // 2. Kalkış ve varış noktası aynı olan (örn: Büyükada → Büyükada) anlamsız/hatalı seferler ASLA render edilemez!
  if (
    (!props.isTimetablePreview && dynState.isExpired && props.status !== "CANCELLED" && !props.previousCancellationAt) ||
    !props.origin ||
    !props.destination ||
    props.origin.trim() === props.destination.trim() ||
    dynState.currentOrigin.trim() === dynState.destination.trim()
  ) {
    return null;
  }

  const ringOriginMatch = props.destination.match(/ring\s*\(([^)]+)\)/i);
  const ringOrigin = ringOriginMatch ? ringOriginMatch[1].trim() : null;
  const isUnderway = dynState.currentOrigin.trim() !== props.origin.trim();
  const routeDestinationDisplay =
    isUnderway && ringOrigin
      ? ringOrigin
      : !isUnderway && ringOrigin
      ? `${props.origin} (Ring)`
      : dynState.destination;

  const destTransit = getPierTransit(dynState.destination);
  const primaryTransit = destTransit[0];

  const isDirect = !props.stops || props.stops.length === 0;

  // KULLANICI KURALI: Son 5 dakikada sefer saati de yanıp sönsün
  const isLast5Minutes = !isOtherDayPreview && !!dynState.countdown && !dynState.isDeparted;

  // KULLANICI KURALI: İptal Sefer Tespiti (/ İPTAL Kırmızı Yanıp Sönen Rozet) — ortak tek doğruluk kaynağı
  const isCancelled = !isOtherDayPreview && isTripCancelled({ status: props.status, delayText: props.delayText }, dynState);

  // YETİŞME MODU: Tahmini son giriş penceresi (turnike + rampa güvenlik payı).
  const boarding = !isOtherDayPreview ? (dynState.boardingDeadline ?? null) : null;
  const canBoard = !isOtherDayPreview && !isCancelled && props.cancellationVerified === true && !dynState.isDeparted;
  const showLastEntrySoon = canBoard && boarding?.isWithinWarningWindow === true;
  const showLastEntryPassed = canBoard && boarding?.isPastLastEntry === true;

  // Kalan Saniyeyi Hesapla
  let remainingSec = 0;
  if (dynState.countdown) {
    const parts = dynState.countdown.split(':').map(Number);
    if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
      remainingSec = parts[0] * 60 + parts[1];
    }
  }

  // KULLANICI KURALI: Son 60 Saniye Dairesel Kalan Saniye Geri Sayım Göstergesi
  const isLastMinute = !isOtherDayPreview && !isCancelled && !dynState.isDeparted && remainingSec > 0 && remainingSec <= 60;

  // ERİŞİLEBİLİRLİK: Saniyelik geri sayım ekran okuyucuya ASLA canlı okunmaz.
  // Yalnızca kritik eşiklerde (5 dk / 2 dk) tek seferlik polite duyuru yapılır.
  const minsLeft = dynState.minutesUntilDeparture;
  const liveThresholdAnnouncement =
    isOtherDayPreview || isCancelled || dynState.isDeparted || minsLeft == null
      ? null
      : minsLeft <= 2
      ? "Kalkışa 2 dakika veya daha az kaldı"
      : minsLeft <= 5
      ? "Kalkışa 5 dakika kaldı"
      : null;
  const ringRatio = isLastMinute ? Math.max(0, Math.min(1, remainingSec / 60)) : 1;
  const ringCircumference = 94.2; // 2 * PI * 15
  const ringOffset = ringCircumference * (1 - ringRatio);
  let ringColor = "#f59e0b";
  if (remainingSec <= 20) ringColor = "#ef4444";
  else if (remainingSec <= 40) ringColor = "#f97316";

  // Gece Seferi Tespiti (00:00 - 05:59 arası seferler UKOME Çift Tarife)
  const departureHour = parseInt(dynState.currentDepartureTime.split(":")[0], 10);
  const isNightTrip = !isNaN(departureHour) && departureHour >= 0 && departureHour < 6;

  // Çok duraklı veya ada ring seferi tespiti
  const hasMultiStops = Boolean(
    (props.stops && props.stops.length > 0) ||
    props.destination.includes("Ring") ||
    (props.routeTitle && props.routeTitle.includes("Ring"))
  );

  const scheduleDto: ScheduleCardDto = {
    id: props.id,
    origin: props.origin,
    destination: props.destination,
    operator: props.operator,
    routeTitle: props.routeTitle,
    departureTime: props.departureTime,
    departureTime12: props.departureTime12,
    status: props.status,
    targetTimeIso: props.targetTimeIso,
    delayText: props.delayText,
    platform: props.platform,
    platformSource: props.platformSource,
    price: props.price,
    priceSource: props.priceSource,
    progress: props.progress,
    stops: props.stops,
    arrivalTime: props.arrivalTime,
    derivedArrivalTime: props.derivedArrivalTime,
    arrivalSource: props.arrivalSource,
    vessel: props.vessel,
  };

  const handleToggleFavorite = () => {
    triggerHaptic(isFav ? "light" : "success");
    toggleFavorite(routeKey);
  };

  const handleToggleAlarm = async () => {
    triggerHaptic(hasAlarm ? "light" : "medium");
    await requestNotificationPermission();
    toggleAlarm(props.id);
  };

  const handleShareTrip = () => {
    triggerHaptic("light");
    const org = dynState.currentOrigin || props.origin;
    const dst = routeDestinationDisplay || props.destination;
    const dep = dynState.currentDepartureTime || props.departureTime;
    const shareUrl =
      typeof window !== "undefined"
        ? `${window.location.origin}/?from=${encodeURIComponent(org)}&to=${encodeURIComponent(props.destination)}`
        : "https://gemi2-one.vercel.app";
    const shareText = `⛴️ ${dep} ${org} → ${dst} (${props.operator}) vapur seferi · ${shareUrl}`;

    if (typeof navigator !== "undefined" && navigator.share) {
      navigator
        .share({
          title: `${dep} ${org} → ${dst} Vapuru`,
          text: shareText,
          url: shareUrl,
        })
        .catch(() => {});
    } else if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(shareText).catch(() => {});
    }
  };

  const handleCardClick = () => {
    setActiveVoyage({
      id: props.id,
      origin: dynState.currentOrigin,
      destination: dynState.destination,
      operator: props.operator,
      departureTime: dynState.currentDepartureTime,
      arrivalTime: props.arrivalTime || "",
      price: props.price,
      vesselName: getReportedVesselName(props.vessel),
    });
    if (props.onClick) props.onClick();
  };

  /**
   * Sefer kartının tıklamalı kapsayıcıya gömülü buton taşıması (nested-interactive)
   * yerine: kapasayıcı görsel/işaretçi düzeyinde kalır, klavye ve ERİŞİLEBİLİRLİK
   * adı tek bir "detay aç" düğmesine geçer. Etkileşimli iç düğmeler (favori/home
   * vb.) zIndex ile üzerinde kalabilir.
   */
  const detailAriaLabel = [
    `${dynState.currentOrigin}'dan ${routeDestinationDisplay}'a`,
    dynState.currentDepartureTime,
    isCancelled
      ? "sefer iptal edildi"
      : props.cancellationVerified !== true
      ? "İptal bilgisi doğrulanamadı"
      : dynState.isDeparted
      ? "sefer hareket etti"
      : minsLeft != null
      ? formatRemainingShort(minsLeft)
      : "zamanında",
    props.operator,
    "seferi, detay için açın",
  ]
    .filter(Boolean)
    .join(", ");

  // KOMPAKT LİSTE GÖRÜNÜMÜ (Yüksek Yoğunluklu İsviçre Tipografisi - Swiss Transit Density)
  if (props.isCompact) {
    return (
      <>
        <div
          onClick={handleCardClick}
          data-trip-id={props.id}
          data-cancelled={isCancelled ? "true" : undefined}
          className={`relative rounded-xl px-2.5 py-1.5 flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2 transition-all cursor-pointer border group shadow-2xs focus-within:outline-none focus-within:ring-2 focus-within:ring-blue-500 ${
            isCancelled
              ? "border-rose-500/70 bg-rose-50/50 dark:bg-rose-950/20 text-slate-800 dark:text-slate-200"
              : dynState.isDeparted
              ? "border-slate-200 dark:border-slate-800/80 bg-slate-50/60 dark:bg-slate-900/40 text-slate-500 dark:text-slate-400 opacity-65"
              : isNightTrip
              ? "border-indigo-400/70 dark:border-indigo-500/50 bg-white dark:bg-[#111726] text-slate-900 dark:text-white"
              : isLastMinute
              ? "border-rose-400 bg-rose-50/30 dark:bg-rose-950/20 text-slate-900 dark:text-white"
              : isLast5Minutes
              ? "border-amber-400/80 bg-amber-50/30 dark:bg-amber-950/20 text-slate-900 dark:text-white"
              : "border-slate-200 dark:border-slate-800/90 hover:border-blue-400 dark:hover:border-blue-500/50 bg-white dark:bg-[#111726] text-slate-900 dark:text-white"
          }`}
        >
          {/* Klavye/ERİŞİLEBİLİRLİK: kartın tek erişilebilir "detay" düğmesi */}
          <button
            type="button"
            onClick={handleCardClick}
            aria-label={detailAriaLabel}
            className="absolute inset-0 z-0 rounded-xl cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          />
          {/* Sol: Saat + Kalan Süre */}
          <div className="flex flex-wrap items-center gap-1.5 shrink-0 min-w-18 w-full sm:w-auto">
            <span
              className={`font-mono font-black text-sm sm:text-base tabular-nums leading-none ${
                isCancelled
                  ? "line-through text-rose-700 dark:text-rose-400"
                  : dynState.isDeparted
                  ? "text-slate-400 dark:text-slate-500"
                  : isLastMinute
                  ? "text-rose-600 dark:text-rose-400 animate-attention font-extrabold"
                  : isNightTrip
                  ? "text-indigo-600 dark:text-indigo-300 font-extrabold"
                  : "text-blue-600 dark:text-blue-400"
              }`}
            >
              {dynState.currentDepartureTime}
            </span>

            {isOtherDayPreview ? (
              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                {props.dayPreviewLabel}
              </span>
            ) : isCancelled ? <TripStatusBadge status="CANCELLED" /> : props.cancellationVerified !== true ? <span className="text-[10px] text-amber-700 dark:text-amber-300">{props.previousCancellationAt?"Son doğrulanmış durum: İptal · güncel durum doğrulanamadı":"İptal bilgisi doğrulanamadı"}</span> : dynState.isDeparted ? (
              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
                {t("departed")}
              </span>
            ) : dynState.countdown && !isCancelled ? (
              <span className={`text-[9px] font-mono font-black px-1.5 py-0.5 rounded tabular-nums border ${
                remainingSec > 0 && remainingSec <= 60
                  ? "bg-rose-600 text-white border-rose-500 animate-chip-flash font-extrabold shadow-2xs"
                  : remainingSec > 0 && remainingSec <= 180
                  ? "bg-amber-500 text-slate-950 border-amber-400 font-extrabold shadow-2xs"
                  : "bg-amber-100 dark:bg-amber-500/20 text-amber-700 dark:text-amber-200 border-amber-300/60 dark:border-amber-500/30"
              }`}>
                {remainingSec > 0 && remainingSec <= 60 ? remainingSec + "s" : dynState.countdown}
              </span>
            ) : dynState.minutesUntilDeparture != null && dynState.status === "ON_TIME" && !isCancelled ? (
              <span className="text-[9px] font-mono font-black px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700 tabular-nums whitespace-nowrap">
                {formatRemainingShort(dynState.minutesUntilDeparture)}
              </span>
            ) : null}

            {/* YETİŞME MODU: son giriş penceresi */}
            {showLastEntryPassed ? (
              <span
                title="Tahmini: turnike + rampa geçiş payı. Resmî kapı kapanış saati değildir."
                className="text-[10px] font-black px-1.5 py-0.5 rounded bg-rose-600 text-white border border-rose-500 whitespace-nowrap"
              >
                {t("lastEntryPassed")}
              </span>
            ) : showLastEntrySoon ? (
              <span
                title="Tahmini: turnike + rampa geçiş payı. Resmî kapı kapanış saati değildir."
                className="text-[10px] font-black px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 border border-amber-400 tabular-nums whitespace-nowrap"
              >
                {t("lastEntrySoon")} ~{boarding?.lastEntryHhmm}
              </span>
            ) : null}
          </div>

          {/* Orta: Güzergah + Operatör + Durak & Gece Rozetleri */}
          <div className="relative z-10 flex flex-wrap sm:flex-nowrap items-center gap-1.5 min-w-0 w-full sm:flex-1 text-xs">
            <OperatorLogo operator={props.operator} size="sm" variant="emblem" showName={false} />
            <span title={dynState.currentOrigin} className={`font-bold whitespace-normal break-words max-w-[42%] sm:max-w-none ${isCancelled ? "line-through text-slate-600 dark:text-slate-300" : ""}`}>
              {dynState.currentOrigin}
            </span>
            <span className="text-blue-500 dark:text-blue-400 font-black text-[10px] shrink-0">→</span>
            <span title={dynState.destination} className={`font-bold whitespace-normal break-words max-w-[42%] sm:max-w-none ${isCancelled ? "line-through text-slate-600 dark:text-slate-300" : "text-blue-700 dark:text-blue-300"}`}>
              {routeDestinationDisplay}
            </span>

            {isNightTrip && (
              <span
                title="Gece seferi"
                role="img"
                aria-label="Gece seferi"
                className="inline-flex items-center text-indigo-600 dark:text-indigo-300 shrink-0"
              >
                <Moon size={11} aria-hidden="true" />
              </span>
            )}

            {hasMultiStops && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  props.onSelectHop?.(scheduleDto);
                }}
                title="Ada İskeleleri Arası Biniş Seç"
                aria-label="Ada iskeleleri arası biniş iniş seç"
                className="px-1.5 py-0.5 rounded text-[9px] font-extrabold bg-blue-50 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-700 hover:bg-blue-100 shrink-0 cursor-pointer active:scale-95"
              >
                Seç
              </button>
            )}

            {/* Hızlı Aktarma (Metro / Marmaray / Tramvay) */}
            {primaryTransit && !isCancelled && (
              <span
                className="hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-black bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700/80 shrink-0"
                title={`${dynState.destination} aktarma: ${primaryTransit.name} (${primaryTransit.walkMinutes} dk yürüme)`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${primaryTransit.badgeBg}`} />
                <span>{primaryTransit.line}</span>
                <span className="text-[8px] opacity-75 font-mono">{primaryTransit.walkMinutes}dk</span>
              </span>
            )}
          </div>

          {props.sourceUrl&&<a href={props.sourceUrl} target="_blank" rel="noopener noreferrer" onClick={event=>event.stopPropagation()} className="relative z-10 text-[9px] underline text-slate-600 dark:text-slate-300" title={props.verifiedAt?new Date(props.verifiedAt).toLocaleString("tr-TR",{timeZone:"Europe/Istanbul"}):"Doğrulama zamanı bilinmiyor"}>Resmî tarife · {props.verifiedAt?new Date(props.verifiedAt).toLocaleTimeString("tr-TR",{timeZone:"Europe/Istanbul",hour:"2-digit",minute:"2-digit"}):"doğrulanamadı"}</a>}
          {/* Sağ: Eylemler */}
          <div className="relative z-10 self-end sm:self-auto">
            <ScheduleCardActions
              variant="compact"
              isFav={isFav}
              hasAlarm={hasAlarm}
              onToggleFavorite={handleToggleFavorite}
              onToggleAlarm={handleToggleAlarm}
              onShareTrip={handleShareTrip}
            />
          </div>
        </div>
      </>
    );
  }

  return (
    <div
      onClick={handleCardClick}
      data-trip-id={props.id}
      data-cancelled={isCancelled ? "true" : undefined}
      className={`relative h-full rounded-2xl px-3.5 py-3 flex flex-col justify-between gap-2 transition-all duration-150 cursor-pointer group border active:scale-[0.99] touch-manipulation focus-within:outline-none focus-within:ring-2 focus-within:ring-blue-500 theme-card text-slate-900 dark:text-white ${
        isCancelled
          ? "border-rose-400 dark:border-rose-500/80 bg-rose-50/70 dark:bg-rose-950/25 ring-1 ring-rose-500/30 shadow-xs"
          : dynState.isDeparted
          ? "border-slate-200 dark:border-slate-800/80 bg-slate-50/70 dark:bg-slate-900/40 text-slate-500 dark:text-slate-400 opacity-65"
          : props.isFeaturedHero
          ? "border-cyan-500/45 dark:border-cyan-500/45 ring-1 ring-cyan-500/25 shadow-md bg-white dark:bg-[#111c33]"
          : isNightTrip
          ? "border-indigo-400/60 dark:border-indigo-500/40 bg-white dark:bg-[#141d2e] shadow-xs dark:shadow-none"
          : isLast5Minutes
          ? "border-amber-400/80 dark:border-amber-500/50 bg-white dark:bg-[#141d2e] shadow-xs ring-1 ring-amber-400/20"
          : "border-slate-200 dark:border-slate-700/60 hover:border-blue-400 dark:hover:border-blue-500/40 bg-white dark:bg-[#141d2e] shadow-xs dark:shadow-none"
      }`}
    >
      {/* Klavye/ERİŞİLEBİLİRLİK: kartın tek erişilebilir "detay" düğmesi */}
      <button
        type="button"
        onClick={handleCardClick}
        aria-label={detailAriaLabel}
        className="absolute inset-0 z-0 rounded-2xl cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      />

      {/* ERİŞİLEBİLİRLİK: yalnızca eşiklerde (5 dk / 2 dk) duyurulur */}
      <span className="sr-only" aria-live="polite" aria-atomic="true">
        {liveThresholdAnnouncement ?? ""}
      </span>

      {/* ARGON + APPLE HIG KAHRAMAN SEFER VITRINI (İLK AKTİF SEFER) */}
      {/* 1. ANA SATIR: Kalkış Zamanı, Rota, Operatör ve Eylemler */}
      <div className="flex items-center justify-between gap-2.5 w-full">
        {/* 1. Sol: Sabit Genişlikli Kalkış Saati & Durum Sütunu (Swiss Grid Hizası) */}
        <div className="flex flex-col items-start justify-center w-[90px] sm:w-[100px] shrink-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className={`font-mono font-extrabold text-xl sm:text-2xl leading-none tabular-nums tracking-tight transition-colors ${
                isCancelled
                  ? "line-through text-rose-700 dark:text-rose-400 font-bold"
                  : dynState.isDeparted
                  ? "text-slate-400 dark:text-slate-500"
                  : isLastMinute
                  ? "text-rose-600 dark:text-rose-400"
                  : isLast5Minutes
                  ? "text-amber-600 dark:text-amber-400"
                  : "text-blue-600 dark:text-blue-400"
              }`}
            >
              {dynState.currentDepartureTime}
            </span>
          </div>
          {props.isContinuous && !isCancelled && (
            <span className="mt-1 inline-flex items-start gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded bg-cyan-500/12 text-cyan-700 dark:text-cyan-300 border border-cyan-500/25 shrink-0 max-w-full leading-tight">
              <Timer size={9} aria-hidden="true" className="mt-px shrink-0" />
              <span className="truncate">
                SÜREKLİ{props.continuousUntil ? ` ${props.continuousUntil}` : ""}
              </span>
            </span>
          )}
          <div className="mt-1.5 flex items-center gap-1.5">
            {isOtherDayPreview ? (
              <span className="px-1.5 py-0.5 rounded-md text-[9.5px] font-semibold bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 inline-flex items-center gap-1 border border-blue-200 dark:border-blue-800 whitespace-nowrap">
                <Calendar size={9} aria-hidden="true" />
                <span>{props.dayPreviewLabel}</span>
              </span>
            ) : isCancelled ? (
              <span className="px-1.5 py-0.5 rounded-md text-[9.5px] font-bold bg-rose-600 text-white inline-flex items-center gap-1 shadow-2xs">
                <Ban size={10} aria-hidden="true" /> İPTAL
              </span>
            ) : dynState.isDeparted ? (
              <span className="px-1.5 py-0.5 rounded-md text-[9.5px] font-semibold bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 inline-flex items-center gap-1 border border-slate-300 dark:border-slate-700">
                <Ship size={10} />
                <span>{t("departed")}</span>
              </span>
            ) : isLastMinute ? (
              <span
                title={`Kalkışa ${remainingSec} saniye kaldı!`}
                className="px-1.5 py-0.5 rounded-md text-[9.5px] font-mono font-bold inline-flex items-center gap-1 bg-rose-500/12 text-rose-700 dark:text-rose-300 border border-rose-500/30 tabular-nums whitespace-nowrap"
              >
                <svg className="w-3.5 h-3.5 -rotate-90 shrink-0" viewBox="0 0 36 36" aria-hidden="true">
                  <circle cx="18" cy="18" r="14" fill="none" stroke="currentColor" strokeWidth="4" className="opacity-20" />
                  <circle
                    cx="18"
                    cy="18"
                    r="14"
                    fill="none"
                    stroke={ringColor}
                    strokeWidth="4"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringOffset}
                    strokeLinecap="round"
                  />
                </svg>
                <span aria-live="off">{remainingSec}s</span>
              </span>
            ) : dynState.countdown ? (
              <span aria-live="off" className="px-1.5 py-0.5 rounded-md text-[10px] font-mono font-bold bg-amber-500/15 text-amber-800 dark:text-amber-200 border border-amber-500/30 whitespace-nowrap inline-flex items-center gap-1">
                <Timer size={10} aria-hidden="true" /> {dynState.countdown}
              </span>
            ) : dynState.minutesUntilDeparture != null && dynState.status === "ON_TIME" ? (
              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-mono font-semibold bg-slate-100 dark:bg-slate-800/90 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 tabular-nums whitespace-nowrap inline-flex items-center gap-0.5">
                {formatRemainingShort(dynState.minutesUntilDeparture)}
              </span>
            ) : (
              <TripStatusBadge status={isCancelled ? "CANCELLED" : props.cancellationVerified === true ? dynState.status : "UNVERIFIED"} delayText={isCancelled ? props.delayText : undefined} />
            )}
          </div>
        </div>

        {/* 2. Orta: Dinamik Güzergah & Hafif Temel Bilgiler */}
        <div className="flex flex-col min-w-0 flex-1 pr-1">
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-extrabold text-sm sm:text-[15px] leading-snug tracking-tight min-w-0">
            <span
              title={dynState.currentOrigin}
              className={`min-w-0 max-w-full break-words ${isCancelled ? "line-through text-slate-500 dark:text-slate-400" : "text-slate-900 dark:text-white"}`}
            >
              {dynState.currentOrigin}
            </span>
            <span className="text-slate-400 dark:text-slate-500 font-bold text-xs shrink-0" aria-hidden="true">→</span>
            <span
              title={dynState.destination}
              className={`min-w-0 max-w-full break-words ${isCancelled ? "line-through text-slate-500 dark:text-slate-400" : "text-blue-600 dark:text-cyan-300 font-bold"}`}
            >
              {routeDestinationDisplay}
            </span>

            {isCancelled && (
              <span className="hidden sm:inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-rose-600 text-white text-[9px] font-bold uppercase tracking-wider shrink-0">
                <AlertTriangle size={9} aria-hidden="true" /> İPTAL
              </span>
            )}
          </div>

          {!isCancelled && props.cancellationVerified !== true && <p className="text-[11px] text-amber-700 dark:text-amber-300">İptal bilgisi doğrulanamadı</p>}
          {props.previousCancellationAt && <p className="text-[11px] text-rose-700 dark:text-rose-300">Son doğrulanmış durum: İptal · {new Date(props.previousCancellationAt).toLocaleString("tr-TR",{timeZone:"Europe/Istanbul"})} · güncel durum doğrulanamadı. {props.previousCancellationSource&&<a href={props.previousCancellationSource} target="_blank" rel="noopener noreferrer" className="underline">İptal kaynağı</a>}</p>}
          {props.sourceUrl && <a href={props.sourceUrl} target="_blank" rel="noopener noreferrer" onClick={event=>event.stopPropagation()} className="relative z-10 text-[10px] underline text-slate-600 dark:text-slate-300">Resmî tarife · son kontrol {props.verifiedAt ? new Date(props.verifiedAt).toLocaleString("tr-TR", {timeZone:"Europe/Istanbul"}) : "doğrulanamadı"}</a>}
          {props.validityKind === "CHECKED_DAY" && <p className="text-[10px] text-slate-600 dark:text-slate-300">Kaynakta dönem sınırı belirtilmedi; yalnız seçili hizmet günü için kontrol edildi.</p>}
          {isCancelled && props.delayText && (
            <div className="text-[10px] font-semibold text-rose-700 dark:text-rose-300 mt-0.5 truncate">
              <AlertTriangle size={10} className="inline mr-0.5" aria-hidden="true" /> {props.delayText}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1.5 text-[11px] text-slate-500 dark:text-slate-400 min-w-0">
            <OperatorLogo
              operator={props.operator}
              size="sm"
              variant="emblem"
              showName
              className="sm:w-[132px] shrink-0"
            />

            <span className="hidden sm:inline text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>

            <span className="text-slate-600 dark:text-slate-300 text-[10.5px] font-medium shrink-0">
              {props.stopsUnverified
                ? "Duraklar doğrulanamadı"
                : isDirect
                ? t("direct")
                : `${props.stops?.length} ${t("stops")}`}
            </span>

            {isNightTrip && !isCancelled && (
              <span
                title="Gece seferi"
                role="img"
                aria-label="Gece seferi"
                className="inline-flex items-center text-indigo-600 dark:text-indigo-300 shrink-0"
              >
                <Moon size={11} aria-hidden="true" />
              </span>
            )}

            {canBoard && boarding && (showLastEntryPassed || showLastEntrySoon) && (
              <span
                title="Tahmini: turnike + rampa geçiş payı. Resmî kapı kapanış saati değildir."
                className={`hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold tabular-nums whitespace-nowrap border ${
                  showLastEntryPassed
                    ? "bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25"
                    : "bg-amber-500/12 text-amber-800 dark:text-amber-300 border-amber-500/25"
                }`}
              >
                {showLastEntryPassed ? (
                  <>
                    <Siren size={10} aria-hidden="true" />
                    <span>{t("lastEntryPassed")} ~{boarding.lastEntryHhmm}</span>
                  </>
                ) : (
                  <>
                    <Timer size={10} aria-hidden="true" />
                    <span>{t("lastEntrySoon")} ~{boarding.lastEntryHhmm}</span>
                  </>
                )}
              </span>
            )}
          </div>

          {/* Resmî tarife notu: gün bayraklarının anlatamadığı kısıt (örn. yalnızca Cuma) */}
          {props.serviceNote && !props.isCompact && (
            <div
              className="mt-1 text-[10px] font-medium text-amber-700 dark:text-amber-300/90 truncate"
              title={props.serviceNote}
            >
              {props.serviceNote}
            </div>
          )}
        </div>

        {/* 3. Sağ: Hızlı Eylemler (Paylaş, Favori, Alarm, Detay Oku) */}
        <div className="relative z-10">
          <ScheduleCardActions
            variant="full"
            isFav={isFav}
            hasAlarm={hasAlarm}
            onToggleFavorite={handleToggleFavorite}
            onToggleAlarm={handleToggleAlarm}
            onShareTrip={handleShareTrip}
          />
        </div>
      </div>

      {/* 2. YEDEK GÜZERGAH ŞERİDİ */}
      {!props.isCompact && !props.stopsUnverified && (!props.stops || props.stops.length === 0) && dynState.activeChain && dynState.activeChain.length > 1 && (
        <div className="w-full pt-1.5 mt-0.5 border-t border-slate-100 dark:border-slate-800/80">
          <div className="flex flex-wrap items-center gap-1 text-[11px]">
            <span className="text-[9.5px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider shrink-0 mr-0.5">
              Duraklar:
            </span>
            {dynState.activeChain.map((wp, idx) => {
              const isFirst = idx === 0;
              const isLast = idx === dynState.activeChain.length - 1;
              return (
                <div key={`${wp.name}-${idx}`} className="inline-flex items-center gap-1">
                  <span
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold border transition-colors max-w-full min-w-0 ${
                      isFirst
                        ? "bg-emerald-50 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-600/50"
                        : isLast
                        ? "bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 border-blue-200 dark:border-blue-700/60 font-black"
                        : "bg-slate-100 dark:bg-slate-800/90 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                    }`}
                  >
                    <span className="truncate">{wp.name}</span>
                    <span className="font-mono text-[9px] opacity-80 tabular-nums shrink-0">({wp.time})</span>
                  </span>
                  {!isLast && (
                    <span className="text-slate-300 dark:text-slate-600 font-extrabold text-[9px]">
                      →
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 3. TRANSIT ROTA ÇİZGİSİ ŞEMASI */}
      {!props.isCompact && props.stops && props.stops.length > 0 && (
        <TransitRouteSchematic
          origin={props.origin}
          destination={props.destination}
          departureTime={props.departureTime}
          arrivalTime={props.arrivalTime}
          stops={props.stops}
          operator={props.operator}
          onDark={false}
          underway={dynState.underway}
          soonDeparturePier={!isOtherDayPreview && dynState.countdown && !dynState.isDeparted ? dynState.currentOrigin : null}
        />
      )}

      {props.isFeaturedHero && isHeroHeritageOpen && (
        <VesselHeritageModal
          isOpen={isHeroHeritageOpen}
          onClose={() => setIsHeroHeritageOpen(false)}
          initialVesselName={getReportedVesselName(props.vessel)}
        />
      )}

      {props.isFeaturedHero && isHeroRadarOpen && (
        <MarineAisRadarModal
          isOpen={isHeroRadarOpen}
          onClose={() => setIsHeroRadarOpen(false)}
          origin={dynState.currentOrigin || props.origin}
          destination={routeDestinationDisplay || props.destination}
        />
      )}
    </div>
  );
}

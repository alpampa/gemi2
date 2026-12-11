"use client";

import { useState, useEffect, useMemo } from "react";
import dynamic from "next/dynamic";

const InteractiveMarineMap = dynamic(
  () => import("@/components/map/InteractiveMarineMap").then((m) => m.InteractiveMarineMap),
  {
    ssr: false,
    loading: () => (
      <div className="w-full h-[250px] bg-slate-900 rounded-2xl animate-pulse flex items-center justify-center text-slate-400 text-xs font-bold">
        Harita Yükleniyor...
      </div>
    ),
  }
);
import { ScheduleCard } from "@/components/schedule/ScheduleCard";
import { TripDetailsSheet } from "@/components/schedule/TripDetailsSheet";
import type { ScheduleCardDto } from "@/lib/types/schedule";
import {
  Search,
  Navigation,
  ArrowLeftRight,
  RotateCcw,
  ChevronDown,
  Sparkles,
  Wind,
  X,
  AlertOctagon,
  SlidersHorizontal,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Share2,
  Compass,
  ArrowRight,
  Star,
} from "lucide-react";
import { matchesTurkishSearch } from "@/lib/utils/search-normalizer";
import { LateNightTransitModal } from "@/components/night/LateNightTransitModal";
import { MissedFerryAssistantModal } from "@/components/planner/MissedFerryAssistantModal";
import { resolveDynamicTrip, isTripCancelled, type DynamicTripResolution } from "@/lib/utils/dynamic-trip";
import { AlarmManager } from "@/components/schedule/AlarmManager";
import { TripPlannerWithMap } from "@/components/planner/TripPlannerWithMap";
import { useLanguageStore } from "@/store/useLanguageStore";
import { usePreferencesStore } from "@/store/usePreferencesStore";
import { TouristTripList } from "@/components/schedule/TouristTripList";
import { useOfflineSync } from "@/hooks/useOfflineSync";
import { useTransitClock } from "@/hooks/useTransitClock";
import { useUrlSearchParams } from "@/hooks/useUrlSearchParams";
import { useHydrated } from "@/hooks/useHydrated";
import { writeLocalStorageValue, removeLocalStorageValue, useLocalStorageValue } from "@/hooks/useLocalStorageValue";
import { LiveTripTrackerBar } from "@/components/schedule/LiveTripTrackerBar";
import { IslandHopPickerModal } from "@/components/schedule/IslandHopPickerModal";
import { PIER_GEO_COORDINATES, calculateDistanceKm } from "@/lib/data/piers";
import { classifyTrip, tripMatchesCategory, type TripCategoryFilter } from "@/lib/utils/schedule-category";
import { resolveTripFreshness } from "@/lib/utils/data-freshness";
import { confirmedDisruptionsForDate, disruptionServiceDate } from "@/lib/utils/dated-disruption";
import { isVerificationFresh } from "@/lib/utils/announcement-evidence";
import { DIS_HAT_UNVERIFIED_NOTE, DIS_HAT_DAY_HINT } from "@/lib/data/dis-hat-schedules";
import { IMMINENT_DEPARTURE_MS, FAST_TICK_THRESHOLD_MIN, SLOW_TICK_INTERVAL_MS } from "@/lib/constants";
import { useAnnouncements } from "@/hooks/useAnnouncements";
import { useAnnouncementStore } from "@/store/useAnnouncementStore";
import { AnnouncementBanner } from "@/components/announcements/AnnouncementBanner";
import { OperatorCancellationRows } from "@/components/announcements/OperatorCancellationRows";
import { buildOperatorCancellationRows } from "@/lib/utils/cancellation-analysis";
import { selectUnverifiedSources, summarizeOperatorCoverage } from "@/lib/utils/announcement-source-status";
import { announcementMatchesCategory } from "@/lib/utils/announcement-filter";
import { ScheduleToolsSheet } from "@/components/schedule/ScheduleToolsSheet";
import { ServiceDataTrustBar, type SourceFreshnessMeta, type SelectedDayFilter } from "@/components/trust/ServiceDataTrustBar";
import { getOperatorRecord, OPERATOR_REGISTRY } from "@/lib/data/operator-registry";
import { triggerHaptic } from "@/lib/utils/haptics";
import { chipBase, chipOff, chipOn, chipSuccess } from "@/lib/ui/button-styles";
import type { MarineWeatherStatus } from "@/lib/services/marine-weather";
import { parseNaturalTransitQuery } from "@/lib/services/ai-transit-assistant";
import { predictFerryDisruption } from "@/lib/services/predictive-disruption-model";
import { trackAppOpenOnce } from "@/lib/utils/analytics-tracker";
import { SponsoredTripRow } from "@/components/schedule/SponsoredTripRow";
import { AdSlot } from "@/components/commercial/AdSlot";
import {
  getSponsoredAdsStore,
  selectContextualSponsoredAd,
  type SponsoredAdOffer,
} from "@/lib/data/sponsored-ads";
import { getReachableDestinations, planJourney, type RouteOption } from "@/lib/services/route-planner";
import { sortTripsForDisplay, tripListLabelKey } from "@/lib/utils/timetable-order";
import { useFavoritesStore } from "@/store/useFavoritesStore";
import { checkTurkishHoliday } from "@/lib/utils/holiday-calendar";

interface ScheduleListClientProps {
  schedules: ScheduleCardDto[];
  serverTimeIso: string;
  initialOrigin?: string;
  marineWeather?: MarineWeatherStatus | null;
  /** GÜVEN KATMANI: resmî kaynakların son doğrulanma üst verisi (sunucudan gelir). */
  sourceFreshness: SourceFreshnessMeta;
}

function getIstanbulDateKey(timestamp: number | string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date(timestamp));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function getDayTypeForDate(dateKey: string, todayKey: string): SelectedDayFilter {
  if (dateKey === todayKey) return "TODAY";
  const [year, month, day] = dateKey.split("-").map(Number);
  if (checkTurkishHoliday(year, month, day).isHoliday) return "SUNDAY";
  const weekday = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Istanbul", weekday: "short",
  }).format(new Date(`${dateKey}T12:00:00+03:00`));
  if (weekday === "Sat") return "SATURDAY";
  if (weekday === "Sun") return "SUNDAY";
  return "WEEKDAY";
}

function addDateDays(dateKey: string, days: number): string {
  const date = new Date(`${dateKey}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function formatShortDate(dateKey: string): string {
  return new Intl.DateTimeFormat("tr-TR", {
    timeZone: "Europe/Istanbul", day: "numeric", month: "short",
  }).format(new Date(`${dateKey}T12:00:00+03:00`));
}

function formatDateWithWeekday(dateKey: string): string {
  return new Intl.DateTimeFormat("tr-TR", {
    timeZone: "Europe/Istanbul", weekday: "short", day: "numeric", month: "short",
  }).format(new Date(`${dateKey}T12:00:00+03:00`)).replace(",", "");
}

export function ScheduleListClient({
  schedules,
  serverTimeIso,
  initialOrigin,
  marineWeather,
  sourceFreshness,
}: ScheduleListClientProps) {
  const { t, language } = useLanguageStore();
  const { touristMode, setTouristMode, proUnlocked, scheduleCategory, setScheduleCategory } = usePreferencesStore();
  const favorites = useFavoritesStore((state) => state.favorites);
  const [tickMs, setTickMs] = useState(1000);
  const { nowMs } = useTransitClock(tickMs, { serverTimeIso });
  const now = nowMs;
  const todayDateKey = getIstanbulDateKey(now);

  const [selectedSchedule, setSelectedSchedule] = useState<ScheduleCardDto | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<TripCategoryFilter>(scheduleCategory);
  const [selectedOrigin, setSelectedOrigin] = useState<string>(initialOrigin || "ALL");
  const [selectedDestination, setSelectedDestination] = useState<string>("ALL");
  const [selectedOperator, setSelectedOperator] = useState<string>("ALL");
  const initialDateKey = getIstanbulDateKey(serverTimeIso);
  const [selectedDate, setSelectedDate] = useState(initialDateKey);
  const activeDate = selectedDate < todayDateKey ? todayDateKey : selectedDate;
  const selectedDayType = getDayTypeForDate(activeDate, todayDateKey);
  const [urlPreferencesLoaded, setUrlPreferencesLoaded] = useState(false);
  // Deep-link parametreleri ve kayıtlı görünüm tercihi dış depolardan okunur;
  // effect yerine hidrasyon sonrası tek seferlik render-sırası uygulaması kullanılır.
  const searchParams = useUrlSearchParams();
  const storedCompactView = useLocalStorageValue("vapur_compact_view");
  const hydrated = useHydrated();
  const lastSelectableDateKey = addDateDays(todayDateKey, 14);
  const selectedDateLabel = activeDate === todayDateKey ? undefined : formatDateWithWeekday(activeDate);
  const [showAllDay, setShowAllDay] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [showPlanner, setShowPlanner] = useState<boolean>(false);
  const [onlyImminent, setOnlyImminent] = useState<boolean>(false);
  const [isCompactDensity, setIsCompactDensity] = useState<boolean>(false);
  const [isToolsOpen, setIsToolsOpen] = useState<boolean>(false);
  const [copiedRouteLink, setCopiedRouteLink] = useState<boolean>(false);


  const toolFilterCount =
    (selectedOperator !== "ALL" ? 1 : 0) +
    (showPlanner ? 1 : 0) +
    (isCompactDensity ? 1 : 0);

  const updateCategory = (category: TripCategoryFilter) => {
    setSelectedCategory(category);
    setScheduleCategory(category);
  };

  // URL Deep-Linking: ?from=, ?to=, ?day=, ?date=, ?cat=, ?allDay= parametreleri ve
  // kayıtlı kompakt görünüm, hidrasyon tamamlandığında BİR KEZ render sırasında
  // uygulanır (React'in "render sırasında durum ayarlama" deseni). Böylece
  // effect içinde senkron setState (cascading render) oluşmaz.
  if (hydrated && !urlPreferencesLoaded) {
    setUrlPreferencesLoaded(true);

    if (storedCompactView !== null) {
      setIsCompactDensity(storedCompactView === "true");
    }

    const fromParam = searchParams.get("from");
    const toParam = searchParams.get("to");
    const dayParam = searchParams.get("day");
    const dateParam = searchParams.get("date");
    const catParam = searchParams.get("cat");
    const allDayParam = searchParams.get("allDay");

    if (fromParam) setSelectedOrigin(fromParam);
    if (toParam) setSelectedDestination(toParam);
    if (fromParam || toParam) {
      // Paylaşılan bir rota bağlantısıyla gelindiğinde kategori kilidini aç
      if (!catParam) setSelectedCategory("ALL");
    }
    if (catParam === "IC_HATLAR" || catParam === "ADALAR" || catParam === "BOGAZ" || catParam === "DIS_HATLAR" || catParam === "ALL") {
      setSelectedCategory(catParam);
    }
    if (dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) && dateParam >= initialDateKey && dateParam <= addDateDays(initialDateKey, 14)) {
      setSelectedDate(dateParam);
    } else if (dayParam === "WEEKDAY" || dayParam === "SATURDAY" || dayParam === "SUNDAY") {
      const mappedDate = Array.from({ length: 8 }, (_, index) => addDateDays(initialDateKey, index))
        .find((date) => getDayTypeForDate(date, initialDateKey) === dayParam);
      if (mappedDate) {
        setSelectedDate(mappedDate);
      }
    }
    if (allDayParam === "1" || allDayParam === "true") {
      setShowAllDay(true);
    }
  }

  // URL Deep-Linking Senkronizasyonu: Seçilen rota ve gün tipini URL'ye yansıt (Paylaşılabilir URL)
  useEffect(() => {
    if (typeof window === "undefined" || !urlPreferencesLoaded) return;
    try {
      const params = new URLSearchParams(window.location.search);
      if (selectedOrigin !== "ALL") params.set("from", selectedOrigin);
      else params.delete("from");

      if (selectedDestination !== "ALL") params.set("to", selectedDestination);
      else params.delete("to");

      params.delete("day");
      if (activeDate !== todayDateKey) params.set("date", activeDate);
      else params.delete("date");

      if (showAllDay) params.set("allDay", "1");
      else params.delete("allDay");

      const qs = params.toString();
      const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ""}`;
      if (nextUrl !== `${window.location.pathname}${window.location.search}`) {
        window.history.replaceState(null, "", nextUrl);
      }
    } catch {}
  }, [selectedOrigin, selectedDestination, activeDate, selectedDate, showAllDay, todayDateKey, urlPreferencesLoaded]);

  const handleToggleDensity = () => {
    setIsCompactDensity((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("vapur_compact_view", String(next));
      } catch {}
      return next;
    });
  };

  const handleShareCurrentRoute = () => {
    triggerHaptic("light");
    if (typeof window === "undefined") return;
    const shareUrl = window.location.href;
    const routeLabel =
      selectedOrigin !== "ALL" && selectedDestination !== "ALL"
        ? `${selectedOrigin} → ${selectedDestination}`
        : selectedOrigin !== "ALL"
        ? `${selectedOrigin} Kalkışlı Seferler`
        : selectedDestination !== "ALL"
        ? `${selectedDestination} Varışlı Seferler`
        : "İstanbul Vapur & Deniz Motoru Seferleri";
    const shareText = `⛴️ ${routeLabel} güncel vapur ve motor tarifesi: ${shareUrl}`;

    if (navigator.share) {
      navigator
        .share({
          title: routeLabel,
          text: shareText,
          url: shareUrl,
        })
        .catch(() => {});
    } else if (navigator.clipboard) {
      navigator.clipboard.writeText(shareUrl).then(() => {
        setCopiedRouteLink(true);
        setTimeout(() => setCopiedRouteLink(false), 2500);
      }).catch(() => {});
    }
  };

  const { isOnline } = useOfflineSync();
  const [isNightTransitOpen, setIsNightTransitOpen] = useState<boolean>(false);
  const [isMissedFerryOpen, setIsMissedFerryOpen] = useState<boolean>(false);
  const [isSearchVisible, setIsSearchVisible] = useState<boolean>(false);
  const [selectedHopSchedule, setSelectedHopSchedule] = useState<ScheduleCardDto | null>(null);

  // CANLI FIRMA DUYURULARI (iptal / düzenleme / ek sefer)
  useAnnouncements();
  const announcements = useAnnouncementStore((s) => s.announcements);
  const disruptions = useAnnouncementStore((s) => s.disruptions);
  const previousDisruptions = useAnnouncementStore((s) => s.previousDisruptions);
  const coverage = useAnnouncementStore((s) => s.coverage);

  // AI 1: DOĞAL DİL ARAMA & AKILLI ASİSTAN
  const aiAnalysis = useMemo(() => {
    return parseNaturalTransitQuery(searchQuery);
  }, [searchQuery]);

  // AI 2: LODOS & HAVA TAHMİNLİ İPTAL RİSK MODELİ
  const disruptionForecast = useMemo(() => {
    return predictFerryDisruption(marineWeather);
  }, [marineWeather]);

  // Duyuru → sefer eşleşmesi: iptal duyurusu ilgili kartı CANCELLED yapar.
  const disruptionByTrip = useMemo(() => {
    return confirmedDisruptionsForDate(disruptions, activeDate, now);
  }, [disruptions, activeDate, now]);
  const uncertainTripIds = useMemo(()=>new Set(disruptions.filter(d=>d.confidence==="UNCERTAIN"&&disruptionServiceDate(d.validDate)===activeDate&&isVerificationFresh(d.checkedAt,now)).map(d=>d.operator+"|"+d.tripId)),[disruptions,activeDate,now]);

  // Yalnız sunucunun doğrulama kapısından geçen seferler gösterilir.
  const effectiveSchedules = useMemo(() => isOnline ? schedules.filter(s => !resolveTripFreshness(s.verifiedAt, now).isExpired) : [], [isOnline, schedules, now]);
  const [sponsoredAds, setSponsoredAds] = useState<SponsoredAdOffer[]>(() => getSponsoredAdsStore());

  useEffect(() => {
    trackAppOpenOnce();
    fetch("/api/ads")
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (json && Array.isArray(json.ads)) {
          setSponsoredAds(json.ads);
        }
      })
      .catch(() => {});
  }, []);

  const activeSponsoredAd = useMemo(() => {
    if (proUnlocked) return null;
    return selectContextualSponsoredAd(sponsoredAds, {
      selectedCategory,
      selectedOrigin,
      selectedDestination,
      searchQuery,
    });
  }, [sponsoredAds, selectedCategory, selectedOrigin, selectedDestination, searchQuery, proUnlocked]);


  // Geolocation states
  const [nearestPier, setNearestPier] = useState<{ name: string; distanceKm: number } | null>(null);
  const [geoStatus, setGeoStatus] = useState<"IDLE" | "LOCATING" | "ACTIVE" | "DENIED">("IDLE");

  const requestLocation = () => {
    if (!navigator.geolocation) {
      setGeoStatus("DENIED");
      return;
    }

    setGeoStatus("LOCATING");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const uLat = position.coords.latitude;
        const uLng = position.coords.longitude;

        let closest: { name: string; distanceKm: number } | null = null;
        let minDistance = Infinity;

        for (const [pierName, coords] of Object.entries(PIER_GEO_COORDINATES)) {
          const dist = calculateDistanceKm(uLat, uLng, coords.lat, coords.lng);
          if (dist < minDistance) {
            minDistance = dist;
            closest = { name: pierName, distanceKm: dist };
          }
        }

        if (closest) {
          setNearestPier(closest);
          setSelectedOrigin(closest.name);
          setGeoStatus("ACTIVE");
          const categoryHasPier =
            selectedCategory === "ALL" ||
            effectiveSchedules.some(
              (s) => s.origin === closest.name && tripMatchesCategory(s, selectedCategory)
            );
          if (!categoryHasPier) {
            updateCategory("ALL");
          }
        }
      },
      (error) => {
        console.warn("Geolocation denied or error:", error.message);
        setGeoStatus("DENIED");
      },
      { timeout: 15000, enableHighAccuracy: true, maximumAge: 0 }
    );
  };

  // Seçilen tarihin gününe uygun seferleri göster.
  const dayFilteredSchedules = useMemo(() => {
    // Seçili tarihin GERÇEK haftanın günü (1=Pazartesi … 7=Pazar). Yalnızca
    // kaynağında gün listesi olan seferler için kullanılır; diğerleri gün tipi
    // bayraklarıyla (Hafta İçi / Cmt / Paz) değerlendirilir.
    const isoWeekday = (() => {
      const jsDay = new Date(`${activeDate}T00:00:00Z`).getUTCDay();
      return jsDay === 0 ? 7 : jsDay;
    })();
    return effectiveSchedules.filter((s) => {
      if (s.serviceDate && s.serviceDate !== activeDate) return false;
      if (s.effectiveFrom && activeDate < s.effectiveFrom) return false;
      if (s.effectiveUntil && activeDate > s.effectiveUntil) return false;
      if (s.runsOnWeekdays && s.runsOnWeekdays.length > 0) {
        return s.runsOnWeekdays.includes(isoWeekday);
      }
      if (selectedDayType === "WEEKDAY") return s.runsWeekday !== false;
      if (selectedDayType === "SATURDAY") return s.runsSaturday !== false;
      if (selectedDayType === "SUNDAY") return s.runsSunday !== false;
      return s.runsToday !== false;
    });
  }, [effectiveSchedules, selectedDayType, activeDate]);

  const isTimetablePreviewMode = showAllDay || activeDate !== todayDateKey;
  const dayPreviewLabel = selectedDateLabel;

  // 1. Filter and resolve dynamic state for active trips
  const activeSchedulesWithDyn = useMemo(() => {
    const rawList = dayFilteredSchedules
      .map((s) => {
        const disruption = disruptionByTrip.get(s.id)?.kind;
        const previous = previousDisruptions.find(d=>d.tripId===s.id&&d.operator===s.operator&&disruptionServiceDate(d.validDate)===activeDate);
        const staleDirectCancellation=s.status==="CANCELLED"&&s.operationalCheckedAt&&!isVerificationFresh(s.operationalCheckedAt,now);
        const overlaySchedule =
          disruption === "CANCELLED"
            ? { ...s, status: "CANCELLED" as const, delayText: s.delayText || "İptal" }
            : previous || staleDirectCancellation ? {...s,status:"UNVERIFIED" as const,delayText:undefined,previousCancellationAt:previous?.checkedAt??s.operationalCheckedAt,previousCancellationSource:previous?.sourceUrl??s.sourceUrl}
            : uncertainTripIds.has(s.operator+"|"+s.id) ? {...s,status:"UNVERIFIED" as const}
            : s;
        const dyn = resolveDynamicTrip(
          overlaySchedule.origin,
          overlaySchedule.destination,
          overlaySchedule.departureTime,
          overlaySchedule.targetTimeIso || new Date().toISOString(),
          overlaySchedule.stops,
          undefined,
          now,
          serverTimeIso,
          overlaySchedule.isContinuous ? overlaySchedule.continuousUntil : undefined,
          activeDate
        );
        if (overlaySchedule.status === "CANCELLED" || overlaySchedule.previousCancellationAt) {
          dyn.currentOrigin = overlaySchedule.origin; dyn.destination = overlaySchedule.destination;
          dyn.currentDepartureTime = overlaySchedule.departureTime; dyn.status = overlaySchedule.status;
          dyn.countdown = null; dyn.underway = null;
        }
        return {
          schedule: overlaySchedule,
          dyn: selectedDayType !== "TODAY"
            ? {
                ...dyn,
                currentOrigin: overlaySchedule.origin,
                destination: overlaySchedule.destination,
                currentDepartureTime: overlaySchedule.departureTime,
                isExpired: false,
                isDeparted: false,
                countdown: null,
                minutesUntilDeparture: null,
              }
            : dyn,
        };
      })
      .filter(({ dyn, schedule }) => {
        if (!isTimetablePreviewMode && dyn.isExpired && schedule.status !== "CANCELLED" && !schedule.previousCancellationAt) return false;
        if (dyn.currentOrigin.trim() === dyn.destination.trim()) return false;
        if (schedule.origin.trim() === schedule.destination.trim()) return false;

        // Kullanıcı belirli bir kalkış ve varış iskelesi seçtiyse veya arama yapıyorsa kategori kilidi kalkar
        if (searchQuery.trim().length > 0) return true;
        if (selectedOrigin !== "ALL" && selectedDestination !== "ALL") return true;
        if (selectedCategory === "ALL") return true;

        return tripMatchesCategory(
          {
            origin: schedule.origin,
            destination: schedule.destination,
            category: schedule.category,
          },
          selectedCategory
        );
      });

    const masterList = selectedOrigin === "ALL" ? rawList.filter((item, idx) => {
      if (item.schedule.status === "CANCELLED" || item.schedule.previousCancellationAt) return true;
      return !rawList.some((other, oIdx) => {
        if (idx === oIdx) return false;
        if (other.schedule.operator !== item.schedule.operator) return false;
        return (other.schedule.stops || []).some(
          (st) => st.name === item.schedule.origin && st.time === item.schedule.departureTime
        );
      });
    }) : rawList;

    const dedupMap = new Map<string, { schedule: ScheduleCardDto; dyn: DynamicTripResolution }>();
    for (const item of masterList) {
      const key = `${item.schedule.operator}:${item.dyn.currentOrigin}→${item.dyn.destination}@${item.dyn.currentDepartureTime}`;
      if (!dedupMap.has(key)) {
        dedupMap.set(key, item);
      } else {
        const existing = dedupMap.get(key)!;
        const itemIsDirect = item.schedule.origin === item.dyn.currentOrigin;
        const existingIsDirect = existing.schedule.origin === existing.dyn.currentOrigin;
        if (itemIsDirect && !existingIsDirect) {
          dedupMap.set(key, item);
        }
      }
    }

    return Array.from(dedupMap.values());
  }, [
    dayFilteredSchedules,
    selectedCategory,
    selectedOrigin,
    selectedDestination,
    selectedDayType,
    isTimetablePreviewMode,
    searchQuery,
    now,
    serverTimeIso,
    disruptionByTrip,
    previousDisruptions,
    uncertainTripIds,
    activeDate,
  ]);

  const uniqueOperators = useMemo(() => {
    return OPERATOR_REGISTRY
      .filter((op) => {
        if (selectedCategory === "ALL") return true;
        return (
          op.category === "HEPSI" ||
          op.category === selectedCategory ||
          op.alsoCategories?.includes(selectedCategory)
        );
      })
      .map((op) => op.name);
  }, [selectedCategory]);

  // Tüm İstanbul iskeleleri (Kategori kilidine takılmadan aktarmalı seçim yapılabilmesi için tüm gün kümesinden üretilir)
  const allPiersInSystem = useMemo(() => {
    const set = new Set<string>();
    dayFilteredSchedules.forEach((s) => {
      set.add(s.origin);
      set.add(s.destination);
      if (s.stops) {
        s.stops.forEach((st) => set.add(st.name));
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, "tr"));
  }, [dayFilteredSchedules]);

  const originOptions = useMemo(() => {
    if (selectedCategory === "ALL") return allPiersInSystem;
    const origins = new Set<string>();
    dayFilteredSchedules.forEach((schedule) => {
      if (!tripMatchesCategory(schedule, selectedCategory)) return;
      origins.add(schedule.origin);
    });
    return Array.from(origins).sort((a, b) => a.localeCompare(b, "tr"));
  }, [allPiersInSystem, dayFilteredSchedules, selectedCategory]);

  const categoryPiers = useMemo(() => {
    if (selectedCategory === "ALL") return allPiersInSystem;
    const piers = new Set<string>();
    dayFilteredSchedules.forEach((schedule) => {
      if (!tripMatchesCategory(schedule, selectedCategory)) return;
      piers.add(schedule.origin);
      piers.add(schedule.destination);
      schedule.stops?.forEach((stop) => piers.add(stop.name));
    });
    return Array.from(piers).sort((a, b) => a.localeCompare(b, "tr"));
  }, [allPiersInSystem, dayFilteredSchedules, selectedCategory]);

  // Varış seçeneklerini yalnızca seçili gün ve işletmede gerçekten yapılabilen
  // doğrudan veya aktarmalı seferlerden oluştur.
  const { directDestinations, transferDestinations } = useMemo(() => {
    if (selectedOrigin === "ALL") {
      return {
        directDestinations: allPiersInSystem,
        transferDestinations: [] as string[],
      };
    }
    const availableSchedules = selectedOperator === "ALL"
      ? dayFilteredSchedules
      : dayFilteredSchedules.filter((schedule) => schedule.operator === selectedOperator);
    let currentMinutes = 0;
    if (!isTimetablePreviewMode) {
      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
      }).format(new Date(now)).split(":");
      currentMinutes = Number(parts[0]) * 60 + Number(parts[1]);
    }
    const reachable = getReachableDestinations(availableSchedules, selectedOrigin, currentMinutes);
    return {
      directDestinations: reachable.direct,
      transferDestinations: reachable.transfer,
    };
  }, [dayFilteredSchedules, selectedOrigin, selectedOperator, allPiersInSystem, isTimetablePreviewMode, now]);

  const handleSelectOrigin = (newOrigin: string) => {
    setSelectedOrigin(newOrigin);
    if (newOrigin !== "ALL" && newOrigin === selectedDestination) {
      setSelectedDestination("ALL");
    }
    // Seçilen iskele mevcut kategoride yoksa kategoriyi otomatik "ALL" yap
    if (newOrigin !== "ALL" && selectedCategory !== "ALL") {
      const hasInCat = dayFilteredSchedules.some((s) => {
        const match = s.origin === newOrigin || s.stops?.some((st) => st.name === newOrigin);
        if (!match) return false;
        return tripMatchesCategory(s, selectedCategory);
      });
      if (!hasInCat) updateCategory("ALL");
    }
  };

  const handleSelectDestination = (newDest: string) => {
    setSelectedDestination(newDest);
    if (newDest !== "ALL" && newDest === selectedOrigin) {
      setSelectedOrigin("ALL");
    }
    if (newDest !== "ALL" && selectedOrigin !== "ALL" && newDest !== selectedOrigin) {
    }
    if (newDest !== "ALL" && selectedCategory !== "ALL") {
      const hasInCat = dayFilteredSchedules.some((s) => {
        const match = s.destination === newDest || s.stops?.some((st) => st.name === newDest);
        if (!match) return false;
        return tripMatchesCategory(s, selectedCategory);
      });
      if (!hasInCat) updateCategory("ALL");
    }
  };

  const swapOriginDestination = () => {
    const prevO = selectedOrigin;
    const prevD = selectedDestination;
    setSelectedOrigin(prevD);
    setSelectedDestination(prevO);
  };

  // Final filtered list
  const filteredList = useMemo(() => {
    const hasSearch = searchQuery.trim().length > 0;
    const q = searchQuery.toLowerCase().trim();

    const filtered = activeSchedulesWithDyn.filter(({ schedule, dyn }) => {
      if (hasSearch) {
        if (aiAnalysis.isAiUnderstood) {
          if (aiAnalysis.origin && !matchesTurkishSearch(schedule.origin, aiAnalysis.origin) && !matchesTurkishSearch(dyn.currentOrigin, aiAnalysis.origin)) {
            return false;
          }
          if (aiAnalysis.destination && !matchesTurkishSearch(schedule.destination, aiAnalysis.destination) && !matchesTurkishSearch(dyn.destination, aiAnalysis.destination)) {
            return false;
          }
          if (aiAnalysis.operator && schedule.operator !== aiAnalysis.operator) {
            return false;
          }
          if (aiAnalysis.afterTime) {
            if (dyn.currentDepartureTime < aiAnalysis.afterTime) return false;
          }
          if (aiAnalysis.onlyImminent && !isTimetablePreviewMode) {
            if (dyn.isDeparted) return false;
            const remainingMs = new Date(dyn.currentTargetIso).getTime() - now;
            if (remainingMs > IMMINENT_DEPARTURE_MS) return false;
          }
        } else {
          const inOrigin = matchesTurkishSearch(schedule.origin, q) || matchesTurkishSearch(dyn.currentOrigin, q);
          const inDest = matchesTurkishSearch(schedule.destination, q) || matchesTurkishSearch(dyn.destination, q);
          const inOperator = matchesTurkishSearch(schedule.operator, q);
          const inRoute = matchesTurkishSearch(schedule.routeTitle, q);
          const inStops = schedule.stops?.some((st) => matchesTurkishSearch(st.name, q));
          if (!inOrigin && !inDest && !inOperator && !inRoute && !inStops) return false;
        }
      } else {
        if (selectedOrigin !== "ALL") {
          const isDirectOrigin = schedule.origin === selectedOrigin || dyn.currentOrigin === selectedOrigin;
          const isStopOrigin = schedule.stops?.some((st) => st.name === selectedOrigin);
          if (!isDirectOrigin && !isStopOrigin) return false;
        }

        if (selectedDestination !== "ALL") {
          const isDirectDest = schedule.destination === selectedDestination || dyn.destination === selectedDestination;
          const isStopDest = schedule.stops?.some((st) => st.name === selectedDestination);
          if (!isDirectDest && !isStopDest) return false;

          // Yön doğrulaması: Kalkış durağı varış durağından önce gelmeli
          if (selectedOrigin !== "ALL") {
            const allStops = [schedule.origin, ...(schedule.stops?.map((x) => x.name) || []), schedule.destination];
            const origIdx = allStops.indexOf(selectedOrigin);
            const destIdx = allStops.indexOf(selectedDestination);
            if (origIdx !== -1 && destIdx !== -1 && origIdx >= destIdx) return false;
          }
        }

        if (selectedOperator !== "ALL") {
          if (schedule.operator !== selectedOperator) return false;
        }
      }

      if (onlyImminent && !isTimetablePreviewMode) {
        if (dyn.isDeparted) return false;
        const remainingMs = new Date(dyn.currentTargetIso).getTime() - now;
        if (remainingMs > IMMINENT_DEPARTURE_MS) return false;
      }

      return true;
    });
    // Sıralama ayrı modülde: tüm gün modunda geçmiş seferler listenin başına
    // konmaz (bkz. lib/utils/timetable-order.ts).
    return sortTripsForDisplay(filtered, isTimetablePreviewMode);
  }, [
    activeSchedulesWithDyn,
    selectedOrigin,
    selectedDestination,
    selectedOperator,
    searchQuery,
    onlyImminent,
    isTimetablePreviewMode,
    aiAnalysis,
    now,
  ]);

  const upcomingTrips = filteredList;

  // P1-2: Doğrudan sefer bulunmayan iki iskele seçildiğinde (ör. Sarıyer → Büyükada veya Beykoz → Kartal)
  // otomatik olarak 1-Aktarmalı Deniz Rotalarını hesapla!
  const transferSuggestions = useMemo<RouteOption[]>(() => {
    if (selectedOrigin === "ALL" || selectedDestination === "ALL" || selectedOrigin === selectedDestination) {
      return [];
    }
    if (upcomingTrips.length > 0) return [];

    let currMinutes = 0;
    if (!isTimetablePreviewMode) {
      const formatter = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Europe/Istanbul",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      });
      const parts = formatter.format(new Date(now)).split(":");
      currMinutes = parseInt(parts[0], 10) * 60 + parseInt(parts[1], 10);
    }

    const availableSchedules = selectedOperator === "ALL"
      ? dayFilteredSchedules
      : dayFilteredSchedules.filter((schedule) => schedule.operator === selectedOperator);
    return planJourney(availableSchedules, selectedOrigin, selectedDestination, currMinutes)
      .filter((route) => route.type === "TRANSFER");
  }, [selectedOrigin, selectedDestination, selectedOperator, upcomingTrips.length, dayFilteredSchedules, isTimetablePreviewMode, now]);

  useEffect(() => {
    const urgent = upcomingTrips.some(
      ({ dyn }) =>
        dyn.countdown != null ||
        (dyn.minutesUntilDeparture != null && dyn.minutesUntilDeparture <= FAST_TICK_THRESHOLD_MIN)
    );
    const nextTick = urgent ? 1000 : SLOW_TICK_INTERVAL_MS;
    // Saat frekansı yalnızca aciliyet değiştiğinde güncellenir; effect içinde
    // senkron setState yerine bir sonraki makro göreve devredilir (kural:
    // cascading render yok, davranış aynı).
    const timer = setTimeout(() => setTickMs(nextTick), 0);
    return () => clearTimeout(timer);
  }, [upcomingTrips]);

  const cancelledTrips = useMemo(() => {
    return activeSchedulesWithDyn.filter(
      ({ schedule, dyn }) => isTripCancelled(schedule, dyn) && !dyn.isDeparted && !dyn.isExpired
    );
  }, [activeSchedulesWithDyn]);

  /**
   * Firma başına tek satır modeli. Kaynaklar:
   *  - tarifede karşılığı olan kesin iptal seferler (disruption + tarife),
   *  - doğrulanmış iptal duyuruları (uğrak / hat maddeleri),
   *  - doğrulanamayan kaynaklar ("iptal yok" denmesin).
   */
  const savedNoticeScope = useLocalStorageValue("gemi2:notice-scope");
  const noticeScope = savedNoticeScope === "ALL" || savedNoticeScope === "FAVORITES" ? savedNoticeScope : "CURRENT";
  const favoriteNoticeCategories = useMemo(() => {
    const matched = effectiveSchedules.filter(s => favorites.some(f => f.replace(/➔/g,"→") === s.origin+" → "+s.destination));
    return (["IC_HATLAR","ADALAR","BOGAZ","DIS_HATLAR"] as const).filter(c => matched.some(s => tripMatchesCategory(s,c)));
  }, [favorites,effectiveSchedules]);
  const hasCurrentSearch = selectedOrigin !== "ALL" || selectedDestination !== "ALL";
  const { relevantAnnouncements, relevantCoverage } = useMemo(() => {
    const noticeCategories: TripCategoryFilter[] = noticeScope === "ALL" ? ["ALL"] :
    noticeScope === "FAVORITES" && !hasCurrentSearch && favoriteNoticeCategories.length ? favoriteNoticeCategories : [selectedCategory];
    const relevantAnnouncements = announcements.filter(a => noticeCategories.some(c => announcementMatchesCategory(a,c)));
    const relevantCoverage = coverage.filter(c => {
    const op = getOperatorRecord(c.operator);
    return noticeCategories.includes("ALL") || !op || op.category === "HEPSI" ||
      noticeCategories.some(category => category !== "ALL" && (op.category === category || op.alsoCategories?.includes(category)));
  });
    return { relevantAnnouncements, relevantCoverage };
  }, [noticeScope,hasCurrentSearch,favoriteNoticeCategories,selectedCategory,announcements,coverage]);
  const cancellationRows = useMemo(() => {
    const categoryAnnouncements = relevantAnnouncements;
    return buildOperatorCancellationRows({
      announcements: categoryAnnouncements,
      cancelledTrips: cancelledTrips.map(({ schedule, dyn }) => ({
        tripId: schedule.id,
        departureTime: dyn.currentDepartureTime,
        origin: schedule.origin,
        destination: schedule.destination,
        operator: schedule.operator,
      })),
      unverified: selectUnverifiedSources(relevantCoverage),
    });
  }, [relevantAnnouncements, cancelledTrips, relevantCoverage]);

  const coverageOverview = useMemo(() => {
    const cancelledOps = new Set(
      cancellationRows
        .filter((r) => r.status === "HAS_CANCELLATIONS")
        .map((r) => r.operator)
    );
    const unverifiedOps = new Set(
      cancellationRows
        .filter((r) => r.status === "UNVERIFIED_ONLY")
        .map((r) => r.operator)
    );
    return summarizeOperatorCoverage({
      operators: OPERATOR_REGISTRY.map((op) => op.name),
      coverage,
      cancelledOperators: cancelledOps,
      unverifiedOperators: unverifiedOps,
    });
  }, [cancellationRows, coverage]);

  return (
    <>
      <AlarmManager schedules={dayFilteredSchedules} />

      {/* CANLI FIRMA DUYURU BANDI — seçili kategoriye göre filtrelenir (Dış Hatlar Adalar'a sızmaz) */}
      <AnnouncementBanner announcements={relevantAnnouncements} category="ALL" />

      {/* ÇEVRİMDIŞI PWA GÖSTERGESİ — Yalnızca gerçek çevrimdışı durumda tek satır olarak görünür */}
      {!isOnline && (
        <div className="px-3 pt-1.5 animate-fadeIn">
          <div className="px-3 py-1.5 rounded-xl bg-slate-900/90 text-slate-200 border border-slate-700/80 text-[11px] font-bold flex items-center justify-between shadow-xs">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse shrink-0" />
              <span>Çevrimdışı — Sefer bilgisi doğrulanamadı</span>
            </div>
            <span className="text-[9.5px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 font-bold shrink-0">
              PWA Çevrimdışı
            </span>
          </div>
        </div>
      )}

      {/* 1. BİRLEŞİK SEFER KONTROL ÇUBUĞU (Tarih + Güzergâh + Hat Kategorisi + Hızlı Filtreler) */}
      <div className="px-3 sm:px-4 pt-3 pb-2 text-slate-900 dark:text-white relative z-20">
        <div className="w-full rounded-2xl border border-slate-200/90 dark:border-slate-800/90 bg-white/90 dark:bg-slate-900/75 backdrop-blur-md shadow-xs p-2 sm:p-2.5 space-y-2">
          {/* Masaüstünde tek satır kontrol barı; mobilde akıcı 3 satır */}
          <div className="flex flex-col lg:flex-row lg:items-center gap-2">
            {/* Tarih Seçici */}
            <div className="flex items-center gap-1 lg:shrink-0">
              <button
                type="button"
                aria-label="Önceki gün"
                disabled={activeDate <= todayDateKey}
                onClick={() => {
                  triggerHaptic("light");
                  setSelectedDate(addDateDays(activeDate, -1));
                }}
                className="w-11 h-11 shrink-0 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <ChevronLeft size={17} aria-hidden="true" />
              </button>

              <label className="relative flex-1 lg:flex-initial lg:min-w-[148px] h-11 rounded-xl px-3 border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 hover:bg-slate-100 dark:hover:bg-slate-800/80 text-slate-900 dark:text-white cursor-pointer flex items-center justify-center gap-2 transition-colors">
                <Calendar size={14} className="shrink-0 text-cyan-600 dark:text-cyan-300" aria-hidden="true" />
                <span className="truncate text-xs font-bold tabular-nums">
                  {activeDate === todayDateKey
                    ? `Bugün · ${formatShortDate(activeDate)}`
                    : formatDateWithWeekday(activeDate)}
                </span>
                <input
                  type="date"
                  aria-label="Sefer tarihini seç"
                  min={todayDateKey}
                  max={lastSelectableDateKey}
                  value={activeDate}
                  onChange={(event) => {
                    const date = event.target.value;
                    if (!date) return;
                    triggerHaptic("light");
                    setSelectedDate(date);
                  }}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                />
              </label>

              <button
                type="button"
                aria-label="Sonraki gün"
                disabled={activeDate >= lastSelectableDateKey}
                onClick={() => {
                  triggerHaptic("light");
                  setSelectedDate(addDateDays(activeDate, 1));
                }}
                className="w-11 h-11 shrink-0 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <ChevronRight size={17} aria-hidden="true" />
              </button>

              {activeDate !== todayDateKey && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic("light");
                    setSelectedDate(todayDateKey);
                  }}
                  className="h-11 shrink-0 px-3 rounded-xl bg-cyan-500/12 hover:bg-cyan-500/20 text-cyan-700 dark:text-cyan-200 border border-cyan-500/30 text-xs font-bold transition-colors cursor-pointer"
                >
                  Bugün
                </button>
              )}
            </div>

            {/* Kalkış ↔ Varış Seçici */}
            <div className="flex-1 min-w-0 flex items-center gap-1.5">
              <div className="relative flex-1 min-w-0">
                <select
                  value={selectedOrigin}
                  onChange={(e) => handleSelectOrigin(e.target.value)}
                  aria-label="Kalkış iskelesi seçin"
                  className="w-full h-11 pl-3 pr-7 bg-slate-50 dark:bg-slate-950/70 text-xs font-semibold text-slate-900 dark:text-slate-100 appearance-none rounded-xl border border-slate-200 dark:border-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 cursor-pointer truncate transition-colors"
                >
                  <option value="ALL">Nereden (Tümü)</option>
                  {originOptions.map((pier) => (
                    <option key={pier} value={pier}>{pier}</option>
                  ))}
                </select>
                <ChevronDown size={13} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              </div>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic("light");
                  swapOriginDestination();
                }}
                title="Kalkış ve Varış İskelesini Değiştir"
                aria-label="Kalkış ve varış iskelesini değiştir"
                className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800/90 text-cyan-700 dark:text-cyan-300 border border-slate-200 dark:border-slate-700 hover:bg-cyan-500 hover:text-slate-950 hover:border-cyan-400 transition-colors cursor-pointer active:scale-95 shrink-0 flex items-center justify-center touch-manipulation"
              >
                <ArrowLeftRight size={14} />
              </button>

              <div className="relative flex-1 min-w-0">
                <select
                  value={selectedDestination}
                  onChange={(e) => handleSelectDestination(e.target.value)}
                  aria-label="Varış iskelesi seçin"
                  className="w-full h-11 pl-3 pr-7 bg-slate-50 dark:bg-slate-950/70 text-xs font-semibold text-slate-900 dark:text-slate-100 appearance-none rounded-xl border border-slate-200 dark:border-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 cursor-pointer truncate transition-colors"
                >
                  <option value="ALL">Nereye (Tümü)</option>
                  {selectedOrigin === "ALL" ? (
                    categoryPiers.map((pier) => (
                      <option key={pier} value={pier}>{pier}</option>
                    ))
                  ) : (
                    <>
                      {directDestinations.length > 0 && (
                        <optgroup label="Doğrudan Sefer Olan İskeleler">
                          {directDestinations.map((pier) => (
                            <option key={pier} value={pier}>{pier}</option>
                          ))}
                        </optgroup>
                      )}
                      {transferDestinations.length > 0 && (
                        <optgroup label="Aktarmalı Deniz Ulaşımı (1 Aktarma)">
                          {transferDestinations.map((pier) => (
                            <option key={pier} value={pier}>{pier} (Aktarmalı)</option>
                          ))}
                        </optgroup>
                      )}
                    </>
                  )}
                </select>
                <ChevronDown size={13} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              </div>

              {(selectedOrigin !== "ALL" || selectedDestination !== "ALL") && (
                <>
                  <button
                    type="button"
                    onClick={handleShareCurrentRoute}
                    title="Seçili rotanın bağlantısını paylaş veya kopyala"
                    aria-label="Rotayı paylaş"
                    className="w-11 h-11 rounded-xl bg-emerald-500/12 hover:bg-emerald-500/22 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 transition-colors cursor-pointer flex items-center justify-center shrink-0 active:scale-95"
                  >
                    <Share2 size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic("light");
                      setSelectedOrigin("ALL");
                      setSelectedDestination("ALL");
                    }}
                    title="İskele seçimini temizle"
                    aria-label="İskele seçimini temizle"
                    className="w-11 h-11 rounded-xl bg-rose-500/12 hover:bg-rose-500/22 text-rose-700 dark:text-rose-300 border border-rose-500/30 transition-colors cursor-pointer flex items-center justify-center shrink-0 active:scale-95"
                  >
                    <X size={14} />
                  </button>
                </>
              )}
            </div>

            {/* Hat Kategorisi Segmented Control */}
            <div className="lg:w-[380px] shrink-0 grid grid-cols-4 gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-slate-950/75 border border-slate-200/80 dark:border-slate-800/80">
              <button type="button" onClick={() => { updateCategory(selectedCategory === "IC_HATLAR" ? "ALL" : "IC_HATLAR"); setSelectedOrigin("ALL"); setSelectedDestination("ALL"); }}
                aria-pressed={selectedCategory === "IC_HATLAR"}
                className={`min-h-11 px-2 rounded-lg text-[11px] font-bold cursor-pointer ${selectedCategory === "IC_HATLAR" ? "bg-[#FFC72C] text-slate-950" : "text-slate-600 dark:text-slate-300"}`}>İç Hatlar</button>
              <button
                type="button"
                onClick={() => {
                  updateCategory(selectedCategory === "ADALAR" ? "ALL" : "ADALAR");
                  setSelectedOrigin("ALL");
                  setSelectedDestination("ALL");
                }}
                aria-pressed={selectedCategory === "ADALAR"}
                className={`inline-flex items-center justify-center min-h-9 px-2 rounded-lg text-[11px] font-bold gap-1 transition-all cursor-pointer select-none ${
                  selectedCategory === "ADALAR"
                    ? "bg-[#FFC72C] text-slate-950 shadow-xs font-extrabold"
                    : "text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800/80"
                }`}
              >
                <span aria-hidden="true">🏝️</span>
                <span>Adalar</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  updateCategory(selectedCategory === "BOGAZ" ? "ALL" : "BOGAZ");
                  setSelectedOrigin("ALL");
                  setSelectedDestination("ALL");
                }}
                aria-pressed={selectedCategory === "BOGAZ"}
                className={`inline-flex items-center justify-center min-h-9 px-2 rounded-lg text-[11px] font-bold gap-1 transition-all cursor-pointer select-none ${
                  selectedCategory === "BOGAZ"
                    ? "bg-[#FFC72C] text-slate-950 shadow-xs font-extrabold"
                    : "text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800/80"
                }`}
              >
                <span aria-hidden="true">🌊</span>
                <span>Boğaz</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  updateCategory(selectedCategory === "DIS_HATLAR" ? "ALL" : "DIS_HATLAR");
                  setSelectedOrigin("ALL");
                  setSelectedDestination("ALL");
                }}
                aria-pressed={selectedCategory === "DIS_HATLAR"}
                title="İstanbul dışına yapılan seferler (örn. Çınarcık, Kocadere, Esenköy)"
                className={`inline-flex items-center justify-center min-h-9 px-2 rounded-lg text-[11px] font-bold gap-1 transition-all cursor-pointer select-none whitespace-nowrap ${
                  selectedCategory === "DIS_HATLAR"
                    ? "bg-[#FFC72C] text-slate-950 shadow-xs font-extrabold"
                    : "text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800/80"
                }`}
              >
                <span aria-hidden="true">🚢</span>
                <span>Dış Hatlar</span>
              </button>
            </div>
          </div>

          {selectedCategory === "DIS_HATLAR" && (
            <p className="px-1 text-[10px] leading-snug font-semibold text-amber-700 dark:text-amber-300/90">
              {DIS_HAT_UNVERIFIED_NOTE}
            </p>
          )}

          {/* Hızlı Filtre Kapsülleri */}
          <div className="w-full overflow-x-auto hide-scrollbar flex items-center gap-1.5 pt-1 border-t border-slate-200/70 dark:border-slate-800/80">
            {favorites.map((routeKey) => {
              const [origin, destination] = routeKey.split(" → ");
              if (!origin || !destination) return null;
              return (
                <button
                  key={routeKey}
                  type="button"
                  onClick={() => {
                    setSelectedOrigin(origin);
                    setSelectedDestination(destination);
                    setSelectedOperator("ALL");
                    updateCategory(
                      selectedCategory === "ALL"
                        ? classifyTrip({ origin, destination }) ?? "ALL"
                        : selectedCategory
                    );
                    setShowAllDay(true);
                  }}
                  title={`${origin} → ${destination} seferlerini göster`}
                  className={`${chipBase} gap-1 shrink-0 bg-amber-500/12 text-amber-800 dark:text-amber-200 border-amber-500/35 hover:bg-amber-500/20`}
                >
                  <Star size={11} fill="currentColor" />
                  <span>{origin} → {destination}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setShowAllDay(!showAllDay)}
              aria-pressed={showAllDay}
              title="Sabah ilk vapurdan gece son sefere kadar tüm gün saatlerini göster"
              className={`${chipBase} gap-1.5 ${showAllDay ? chipOn : chipOff}`}
            >
              <Clock size={12} />
              <span>Tüm Gün</span>
            </button>

            <button
              type="button"
              onClick={() => setOnlyImminent(!onlyImminent)}
              aria-pressed={onlyImminent}
              className={`${chipBase} gap-1 ${
                onlyImminent ? chipOn : chipOff
              }`}
            >
              <span aria-hidden="true">⚡</span>
              <span>≤15 dk</span>
            </button>

            <button
              type="button"
              onClick={requestLocation}
              disabled={geoStatus === "LOCATING"}
              className={`${chipBase} gap-1.5 ${
                geoStatus === "ACTIVE" ? chipSuccess : chipOff
              }`}
              title="Konumuma en yakın iskeleyi bul"
            >
              <Navigation size={12} className={geoStatus === "LOCATING" ? "animate-spin" : geoStatus === "ACTIVE" ? "fill-white" : ""} />
              <span>{t("nearestShort")}</span>
            </button>

            <button
              type="button"
              onClick={() => setIsSearchVisible(!isSearchVisible)}
              aria-pressed={isSearchVisible || searchQuery.trim().length > 0}
              className={`${chipBase} gap-1.5 ${
                isSearchVisible || searchQuery.trim().length > 0 ? chipOn : chipOff
              }`}
            >
              <Search size={12} />
              <span>{t("search")}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowPlanner(!showPlanner)}
              aria-pressed={showPlanner}
              className={`${chipBase} gap-1.5 ${showPlanner ? chipOn : chipOff}`}
            >
              <Compass size={12} />
              <span>Harita</span>
            </button>

            <button
              type="button"
              onClick={() => setIsToolsOpen(true)}
              aria-pressed={toolFilterCount > 0}
              className={`${chipBase} gap-1.5 ${toolFilterCount > 0 ? chipOn : chipOff}`}
            >
              <SlidersHorizontal size={12} />
              <span>{t("filtersTools")}{toolFilterCount > 0 ? ` · ${toolFilterCount}` : ""}</span>
            </button>
          </div>
        </div>
      </div>

      {copiedRouteLink && (
        <div className="px-3 pt-1 animate-fadeIn">
          <div className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center justify-between shadow-sm">
            <span>✓ Rota bağlantısı panoya kopyalandı! Arkadaşlarınızla paylaşabilirsiniz.</span>
          </div>
        </div>
      )}

      {/* Farklı Gün Tipi veya Tüm Gün İnceleme Bilgilendirme Şeridi */}
      {isTimetablePreviewMode && (
        <div className="px-3 pt-1.5 animate-fadeIn">
          <div className="px-3 py-1.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/70 text-blue-800 dark:text-blue-200 text-[11px] font-bold flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5">
              <Calendar size={12} className="text-blue-600 dark:text-blue-400 shrink-0" />
              <span>
                {activeDate !== todayDateKey
                  ? `${dayPreviewLabel} seferleri (Tüm Gün 00:00–23:59) inceleniyor`
                  : "Bugünün 24 Saatlik Tüm Sefer Tarifesi (00:00–23:59) gösteriliyor"}
              </span>
            </span>
            <button
              type="button"
              onClick={() => {
                setSelectedDate(todayDateKey);
                setShowAllDay(false);
              }}
              className="px-2 py-0.5 rounded-lg bg-blue-600 text-white text-[10px] font-black cursor-pointer shrink-0 hover:bg-blue-500"
            >
              Canlı Saate Dön
            </button>
          </div>
        </div>
      )}

      {/* GPS Konumu Bildirim Rozeti */}
      {nearestPier && geoStatus === "ACTIVE" && selectedOrigin === nearestPier.name && (
        <div className="px-3 pt-1.5 animate-fadeIn">
          <div className="flex items-center justify-between px-2.5 py-1 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-[11px] animate-fadeIn">
            <span className="flex items-center gap-1.5 font-bold">
              <Navigation size={11} className="fill-emerald-600 text-emerald-600 shrink-0" />
              <span>Konumunuza en yakın iskele: <strong>{nearestPier.name}</strong> (~{nearestPier.distanceKm.toFixed(1)} km)</span>
            </span>
            <button
              onClick={() => {
                setSelectedOrigin("ALL");
                setGeoStatus("IDLE");
              }}
              className="min-h-10 px-2 rounded-lg text-[10px] font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 shrink-0 ml-1 cursor-pointer flex items-center"
            >
              Tümünü Göster
            </button>
          </div>
        </div>
      )}

      {/* 4. İSTEĞE BAĞLI SATIR: ARAMA ÇUBUĞU */}
      {isSearchVisible && (
        <div className="px-3 pt-1.5 animate-fadeIn">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-blue-500" />
            <input
              type="text"
              placeholder={t("searchPlaceholder")}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-8 pr-7 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white text-xs placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all shadow-xs"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 hover:text-rose-500 p-1"
                title={t("clear")}
              >
                ✕
              </button>
            )}
          </div>

          {searchQuery.trim().length > 0 && (
            <div className="mt-1 flex items-center justify-between text-[11px] px-2 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-300 border border-blue-200 dark:border-blue-900">
              <span className="flex items-center gap-1 font-medium truncate">
                <Sparkles size={11} className="text-amber-500 shrink-0" />
                <span>{aiAnalysis.interpretationMessage}</span>
              </span>
              {aiAnalysis.isAiUnderstood && (
                <span className="text-[9px] uppercase tracking-wider font-mono font-bold opacity-75 shrink-0 ml-2">
                  Akıllı Eşleşme
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {/* İPTAL SEFERLER ŞERİDİ — tam genişlik, tek bakışta okunur */}
      <div className="px-3 sm:px-4 pt-2 flex flex-wrap items-center gap-2 text-xs">
        <label className="font-semibold" htmlFor="notice-scope">Duyuru kapsamı</label>
        <select id="notice-scope" value={noticeScope} onChange={e => writeLocalStorageValue("gemi2:notice-scope",e.target.value)} className="min-h-11 rounded-lg border border-slate-300 bg-white px-2 text-slate-900 dark:bg-slate-900 dark:text-white dark:border-slate-700">
          <option value="CURRENT">Seçili hat</option><option value="ALL">Tüm hatlar</option><option value="FAVORITES">Favori hatlarım</option>
        </select>
        {noticeScope === "FAVORITES" && <span className="text-slate-500">{hasCurrentSearch ? "Geçerli aramanız öncelikli." : !favoriteNoticeCategories.length ? "Doğrulanmış favori güzergâh yok; seçili hat gösteriliyor." : "Yalnızca açıkça kaydettiğiniz favoriler kullanılır."}</span>}
        {savedNoticeScope && <button type="button" className="min-h-11 px-2 underline" onClick={() => removeLocalStorageValue("gemi2:notice-scope")}>Tercihi sıfırla</button>}
      </div>
      <OperatorCancellationRows
        rows={cancellationRows}
        coverageOverview={coverageOverview}
        className="px-3 sm:px-4 pt-1.5"
      />

      {/* AI 2: LODOS & METEOROLOJİ ERKEN TAHMİN BİLDİRİMİ */}
      {disruptionForecast.isPredictiveAlertActive && (
        <div className="px-3 sm:px-4 pt-1.5 animate-fadeIn">
          <div className="p-2.5 rounded-xl bg-amber-500/10 dark:bg-amber-950/40 border border-amber-400/30 text-amber-900 dark:text-amber-200 text-xs flex items-start gap-2 shadow-xs">
            <Wind size={16} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between">
                <span className="font-bold tracking-tight">Tahmini Meteorolojik Seyir Riski: {disruptionForecast.headline}</span>
                <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-amber-200 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200 font-bold">
                  Tahmini risk: %{disruptionForecast.cancellationRiskPercent}
                </span>
              </div>
              <p className="text-[11px] mt-0.5 opacity-90 leading-tight">
                {disruptionForecast.recommendation}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Genişletilmiş Harita & Rota Planlayıcı (Açıldığında Görünür) */}
      {showPlanner && (
        <div className="px-3 sm:px-4 pt-2 animate-fadeIn">
          <TripPlannerWithMap
            schedules={dayFilteredSchedules}
            serverTimeIso={serverTimeIso}
            onClose={() => setShowPlanner(false)}
          />
        </div>
      )}

      {touristMode ? (
        <TouristTripList items={upcomingTrips} onExitTouristMode={() => setTouristMode(false)} />
      ) : (
        <div className="px-3 sm:px-4 pt-1.5 pb-36 sm:pb-28 pointer-fine:lg:pb-8">
          {/* SONUÇ & GÜVEN META SATIRI: sefer sayısı + tarife günü/kaynak tazeliği tek satır */}
          <div className="pt-0.5 pb-2 flex items-center gap-2 min-w-0 text-[11px] font-bold text-slate-600 dark:text-slate-400">
            <span className="shrink-0">
              {t(tripListLabelKey(isTimetablePreviewMode))}: <strong className="text-slate-900 dark:text-white text-xs tabular-nums">{upcomingTrips.length}</strong>
            </span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-600 shrink-0">·</span>
            <ServiceDataTrustBar
              serverTimeIso={serverTimeIso}
              freshness={sourceFreshness}
              selectedDayType={selectedDayType}
            />
            {searchQuery.trim().length > 0 && (
              <span className="ml-auto shrink-0 text-blue-700 dark:text-blue-300 font-extrabold bg-blue-100 dark:bg-blue-950/60 border border-blue-300 dark:border-blue-500/30 px-2 py-0.5 rounded text-[11px]">
                🔍 {upcomingTrips.length}
              </span>
            )}
          </div>

          {/* Schedules List — tam genişlik, tek sütun kronolojik zaman çizelgesi */}
          <div className={`flex flex-col ${isCompactDensity ? "gap-2" : "gap-2.5"}`}>
            {upcomingTrips.length > 0 ? (
              upcomingTrips.map(({ schedule, dyn }, idx) => {
                const shouldShowSponsoredRowHere =
                  activeSponsoredAd != null && idx === 7 && upcomingTrips.length >= 8;

                return (
                  <div
                    key={`${schedule.id}-${dyn.currentOrigin}-${dyn.currentDepartureTime}`}
                    className={`flex flex-col min-w-0 ${isCompactDensity ? "gap-2" : "gap-2.5"}`}
                  >
                    <ScheduleCard
                      id={schedule.id}
                      origin={schedule.origin}
                      destination={schedule.destination}
                      operator={schedule.operator}
                      routeTitle={schedule.routeTitle}
                      departureTime={schedule.departureTime}
                      departureTime12={schedule.departureTime12}
                      status={schedule.status}
                      targetTimeIso={schedule.targetTimeIso}
                      serverTimeIso={serverTimeIso}
                      nowMs={nowMs}
                      delayText={schedule.delayText}
                      cancellationVerified={!schedule.previousCancellationAt && schedule.status !== "UNVERIFIED" && (schedule.operationalStatus ? schedule.operationalStatus !== "UNKNOWN" && isVerificationFresh(schedule.operationalCheckedAt, now) : coverage.some(c => c.operator === schedule.operator && c.status === "SCANNED" && !c.partial && isVerificationFresh(c.checkedAt, now)))}
                      previousCancellationAt={schedule.previousCancellationAt}
                      previousCancellationSource={schedule.previousCancellationSource}
                      serviceDate={activeDate}
                      validityKind={schedule.validityKind}
                      sourceUrl={schedule.sourceUrl}
                      verifiedAt={schedule.verifiedAt}
                      vessel={schedule.vessel}
                      platform={schedule.platform}
                      platformSource={schedule.platformSource}
                      price={schedule.price}
                      priceSource={schedule.priceSource}
                      progress={schedule.progress}
                      stops={schedule.stops}
                      stopsUnverified={schedule.stopsUnverified}
                      arrivalTime={schedule.arrivalTime}
                      derivedArrivalTime={schedule.derivedArrivalTime}
                      arrivalSource={schedule.arrivalSource}
                      isContinuous={schedule.isContinuous}
                      continuousUntil={schedule.continuousUntil}
                      serviceFrequencyLabel={schedule.serviceFrequencyLabel}
                      serviceNote={schedule.serviceNote}
                      isCompact={isCompactDensity}
                      isFeaturedHero={idx === 0 && !isTimetablePreviewMode}
                      highlightStopName={searchQuery}
                      isTimetablePreview={isTimetablePreviewMode}
                      dayPreviewLabel={dayPreviewLabel}
                      userSelectedOrigin={selectedOrigin}
                      userSelectedDestination={selectedDestination}
                      onClick={() => setSelectedSchedule(schedule)}
                      onSelectHop={(s) => setSelectedHopSchedule(s)}
                    />
                    {shouldShowSponsoredRowHere && (
                      <SponsoredTripRow ad={activeSponsoredAd} isCompact={isCompactDensity} />
                    )}
                    {idx === 9 && upcomingTrips.length > 10 && (
                      <AdSlot slotId="sefer-listesi" className="pt-1" />
                    )}
                  </div>
                );
              })
            ) : transferSuggestions.length > 0 ? (
              /* P1-2: Doğrudan Sefer Olmayan Hatlarda Otomatik 1-Aktarmalı Deniz Rota Önerileri */
              <div className="pointer-fine:xl:col-span-2 rounded-2xl border border-blue-300 dark:border-blue-800/80 bg-white dark:bg-slate-900/80 p-4 space-y-3 shadow-xs">
                <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-2.5">
                  <div>
                    <span className="text-[10px] font-black uppercase tracking-wider text-blue-600 dark:text-blue-400 block">
                      AKILLI DENİZ AKTARMA REHBERİ (1 AKTARMA)
                    </span>
                    <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white">
                      {selectedOrigin} → {selectedDestination} Aktarmalı Deniz Rotaları
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Bu iki iskele arasında doğrudan (direkt) vapur seferi bulunmuyor; aşağıdaki ana aktarma iskeleleri üzerinden deniz yoluyla ulaşabilirsiniz:
                    </p>
                  </div>
                  <span className="px-2.5 py-1 rounded-xl bg-blue-600 text-white font-mono font-black text-xs">
                    {transferSuggestions.length} Alternatif
                  </span>
                </div>

                <div className="space-y-2.5">
                  {transferSuggestions.map((route, rIdx) => (
                    <div
                      key={rIdx}
                      className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/70 flex flex-col gap-2"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-black px-2 py-0.5 rounded bg-purple-100 dark:bg-purple-950 text-purple-800 dark:text-purple-300 border border-purple-300 dark:border-purple-700/60">
                          🔄 {route.transferPier} Aktarmalı
                        </span>
                        <span className="text-xs font-mono font-black text-slate-800 dark:text-slate-200">
                          Toplam {route.durationMinutes} dk · Varış ~{route.arrivalTime}
                        </span>
                      </div>

                      <div className="space-y-1.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-mono font-black text-blue-600 dark:text-blue-400">{route.legs[0].departureTime}</span>
                            <span className="font-bold text-slate-900 dark:text-white truncate">{route.legs[0].origin}</span>
                            <ArrowRight size={12} className="text-slate-400 shrink-0" />
                            <span className="font-bold text-slate-700 dark:text-slate-300 truncate">{route.legs[0].destination}</span>
                          </div>
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                            {route.legs[0].operator}
                          </span>
                        </div>

                        {route.legs[1] && (
                          <>
                            <div className="pl-3 py-0.5 border-l-2 border-dashed border-purple-400 dark:border-purple-500/60 text-[10px] font-bold text-purple-700 dark:text-purple-300">
                              ⏳ {route.transferPier} İskelesinde {route.transferWaitMinutes} dk aktarma beklemesi
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="font-mono font-black text-amber-600 dark:text-amber-400">{route.legs[1].departureTime}</span>
                                <span className="font-bold text-slate-700 dark:text-slate-300 truncate">{route.legs[1].origin}</span>
                                <ArrowRight size={12} className="text-slate-400 shrink-0" />
                                <span className="font-bold text-slate-900 dark:text-white truncate">{route.legs[1].destination}</span>
                              </div>
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                                {route.legs[1].operator}
                              </span>
                            </div>
                          </>
                        )}
                      </div>

                      <div className="flex items-center justify-between pt-1.5 border-t border-slate-200/70 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                        <span>Tahmini Bilet Toplamı:</span>
                        <strong className="font-mono text-emerald-600 dark:text-emerald-400">{route.totalPrice}</strong>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="pointer-fine:xl:col-span-2 p-8 text-center bg-white dark:bg-slate-900/60 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3 shadow-xs">
                <div className="text-3xl">⚓</div>
                <div className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200">
                  {!isOnline
                    ? "Sefer verileri şu anda alınamıyor — internet bağlantısı yok."
                    : searchQuery.trim().length > 0
                    ? `"${searchQuery}" aramasıyla eşleşen aktif vapur seferi bulunamadı.`
                    : language === "en" ? "No scheduled trips found matching your filters." : "Seçtiğiniz saat diliminde aktif sefer bulunamadı."}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                  {isOnline
                    ? "Günün tüm saatlerindeki (00:00–23:59) seferleri görmek için 'Tüm Gün Tarifesini Göster' butonuna tıklayabilir veya filtreleri sıfırlayabilirsiniz."
                    : "Bağlantı geri geldiğinde seferler otomatik olarak yüklenecek."}
                </p>

                {/* Dış Hatlar bugün çalışmıyorsa neden boş olduğu söylenir (uydurma yok). */}
                {isOnline && selectedCategory === "DIS_HATLAR" && (
                  <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 max-w-sm mx-auto rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 px-3 py-2">
                    {DIS_HAT_DAY_HINT}
                  </p>
                )}

                {isOnline && selectedOperator !== "ALL" && (() => {
                  const rec = getOperatorRecord(selectedOperator);
                  if (!rec || rec.dataStatus === "REAL") return null;
                  return (
                    <div className="mx-auto max-w-sm rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 px-3 py-2 text-left">
                      <p className="text-[10px] font-black uppercase tracking-wide text-amber-700 dark:text-amber-400 mb-0.5">
                        {selectedOperator} — veri kaynağı durumu
                      </p>
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                        {rec.statusNote}
                      </p>
                    </div>
                  );
                })()}
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  {!showAllDay && (
                    <button
                      type="button"
                      onClick={() => setShowAllDay(true)}
                      className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs shadow-md transition-all cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <Clock size={13} />
                      <span>Tüm Gün Tarifesini Göster (00:00–23:59)</span>
                    </button>
                  )}
                  {selectedOrigin !== "ALL" && selectedDestination !== "ALL" && (
                    <button
                      type="button"
                      onClick={() => setIsMissedFerryOpen(true)}
                      className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs shadow-md transition-all cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <AlertOctagon size={13} />
                      <span>Alternatif Rota & Kurtarma Planı (Marmaray / Metro)</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery("");
                      setSelectedOrigin("ALL");
                      setSelectedDestination("ALL");
                      updateCategory("ALL");
                      setSelectedOperator("ALL");
                      setSelectedDate(todayDateKey);
                      setShowAllDay(false);
                    }}
                    className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-black text-xs shadow-md transition-all cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <RotateCcw size={13} />
                    <span>Filtreleri Sıfırla ve Tüm Seferleri Göster</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Persistent Live Activity Bar (Sticky Bottom) */}
      <LiveTripTrackerBar />

      {/* Bottom Sheet for Trip Details */}
      <TripDetailsSheet
        schedule={selectedSchedule}
        isOpen={!!selectedSchedule}
        onClose={() => setSelectedSchedule(null)}
        serverTimeIso={serverTimeIso}
      />

      {/* Filtreler & Araçlar Bottom Sheet */}
      <ScheduleToolsSheet
        isOpen={isToolsOpen}
        onClose={() => setIsToolsOpen(false)}
        currentOrigin={selectedOrigin}
        currentDestination={selectedDestination}
        onSelectRoute={(origin, destination, category) => {
          setSelectedOrigin(origin);
          setSelectedDestination(destination);
          updateCategory(category);
        }}
        operators={uniqueOperators}
        selectedOperator={selectedOperator}
        onSelectOperator={setSelectedOperator}
        onOpenNightGuide={() => setIsNightTransitOpen(true)}
        showPlanner={showPlanner}
        onTogglePlanner={() => setShowPlanner((v) => !v)}
        isCompactDensity={isCompactDensity}
        onToggleDensity={handleToggleDensity}
        onClearFilters={() => {
          setSelectedOperator("ALL");
          setShowPlanner(false);
          setSelectedDate(todayDateKey);
          setShowAllDay(false);
          if (isCompactDensity) handleToggleDensity();
        }}
      />

      {/* Gece Seferleri & Sabaha Karşı Dolmuş/Taksi Rehberi Modalı */}
      <LateNightTransitModal
        isOpen={isNightTransitOpen}
        onClose={() => setIsNightTransitOpen(false)}
      />

      {/* Global Ada İskeleleri Arası Biniş & İniş Seçim Modalı */}
      <IslandHopPickerModal
        isOpen={!!selectedHopSchedule}
        onClose={() => setSelectedHopSchedule(null)}
        schedule={selectedHopSchedule}
      />

      {/* Vapuru Kaçırdım / Alternatif Marmaray & Metro Planlayıcı Modalı */}
      <MissedFerryAssistantModal
        isOpen={isMissedFerryOpen}
        onClose={() => setIsMissedFerryOpen(false)}
        origin={selectedOrigin !== "ALL" ? selectedOrigin : "Kadıköy"}
        destination={selectedDestination !== "ALL" ? selectedDestination : "Eminönü"}
        missedDepartureTime={new Date(now).toLocaleTimeString("tr-TR", {
          timeZone: "Europe/Istanbul",
          hour: "2-digit",
          minute: "2-digit",
          hourCycle: "h23",
        })}
      />
    </>
  );
}

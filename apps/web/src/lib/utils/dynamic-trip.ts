import type { TripStatus, ScheduleCardDto } from "@/lib/types/schedule";
import { getIstanbulParts, compareHhmm, nightRolloverDayOffset } from "@/lib/utils/istanbul-time";
import { normalizeTurkishText } from "@/lib/utils/search-normalizer";
import {
  LIVE_COUNTDOWN_WINDOW_MS,
  BOARDING_THRESHOLD_MS,
  ESTIMATED_TRAVEL_MIN_PER_HOP,
} from "@/lib/constants";
import {
  resolveBoardingDeadline,
  type BoardingDeadline,
} from "@/lib/utils/boarding-deadline";

export interface WaypointItem {
  name: string;
  time: string;
  targetTimeMs: number;
  targetTimeIso: string;
}

export interface DynamicWaypointView {
  name: string;
  time: string;
  state: "COMPLETED" | "CURRENT" | "UPCOMING";
  isOrigin?: boolean;
  isDestination?: boolean;
}

/**
 * Metro tarzı canlı ilerleme: gemi şu an hangi iki iskele arasında, hangi oranda?
 * `ratio` zamana göre doğrusal tahmindir (gerçek GPS değildir).
 */
export interface UnderwaySegment {
  fromIndex: number;
  toIndex: number;
  fromName: string;
  toName: string;
  /** 0..1 — aktif segmentte zamana göre ilerleme */
  ratio: number;
  minutesToArrival: number;
  /** Varışa ≤ 3 dk kaldı — renk vurgusu için */
  isApproaching: boolean;
  /** Seyir tamamlandı, iskelede bekleme (bir sonraki kalkışa kadar) */
  hasArrived: boolean;
}

export interface DynamicTripResolution {
  currentOrigin: string;
  initialOrigin: string;
  destination: string;
  routeTitle: string;
  currentDepartureTime: string;
  currentDepartureTime12: string;
  currentTargetIso: string;
  isDeparted: boolean;         // Kept for UI compatibility; passed departures are removed immediately
  countdown: string | null;    // Active during last 5 minutes (0 to 5 mins)
  minutesUntilDeparture: number | null; // Whole minutes until departure (ceil); null after departure
  status: TripStatus;
  isExpired: boolean;          // True once the last departure time has passed
  waypoints: DynamicWaypointView[];
  activeChain: DynamicWaypointView[];
  activeLegIndex: number;
  /** Gemi şu an iki iskele arasındaysa aktif seyir bilgisi; değilse null */
  underway: UnderwaySegment | null;
  /**
   * Tahmini "son giriş" penceresi (turnike + rampa güvenlik payı).
   * DİKKAT: Resmî kapı kapanış saati DEĞİLDİR; arayüzde "tahmini" etiketiyle
   * gösterilir. Doğrulanmış operatör verisi yoksa uydurulmaz → null.
   */
  boardingDeadline?: BoardingDeadline | null;
}

/**
 * İptal sefer tespiti — tek doğruluk kaynağı.
 * Kart, hero ve liste seçimi aynı kuralı paylaşır (KULLANICI KURALI: / İPTAL rozeti).
 * Not: Türkçe büyük "İ" düzgün eşlensin diye normalizeTurkishText kullanılır
 * (plain toLowerCase "İptal" → "i̇ptal" üretir, "iptal" aramasını kaçırır).
 */
export function isTripCancelled(
  schedule: Pick<ScheduleCardDto, "status" | "delayText">,
  dyn: Pick<DynamicTripResolution, "status">
): boolean {
  return (
    schedule.status === "CANCELLED" ||
    dyn.status === "CANCELLED" ||
    normalizeTurkishText(schedule.delayText).includes("iptal")
  );
}

/** YYYY-MM-DD → ertesi gün YYYY-MM-DD (yerel takvim) */
function incrementDateStr(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + 1));
  return date.toISOString().slice(0, 10);
}

/**
 * Resolves real-time dynamic state of a ferry trip (Marmaray / Metro style progressive route tracking)
 */
export function resolveDynamicTrip(
  initialOrigin: string,
  destination: string,
  departureTime: string,
  targetTimeIso: string,
  stops?: { name: string; time: string }[],
  arrivalTime?: string,
  nowMs: number = Date.now(),
  serverTimeIso?: string,
  /**
   * SÜREKLİ/SIKLIKLI SERVİS penceresinin bitişi (HH:mm).
   * Verilirse kayıt tek bir kalkış değil, `departureTime`–`serviceWindowEnd`
   * arasında süren bir servis olarak yorumlanır: pencere bitmeden "geçti"
   * sayılmaz ve listeden düşürülmez.
   */
  serviceWindowEnd?: string,
  /** Açıkça seçilmiş hizmet günü; dünün aynı saati yarına taşınmaz. */
  serviceDate?: string
): DynamicTripResolution {
  const accurateNow = nowMs;
  const istParts = getIstanbulParts(accurateNow);
  const todayIsoDate = serviceDate ?? istParts.dateStr;

  // Gece seferi (00:00-04:59 kalkış), akşam saatlerinde (20:00+) görüntülenirken
  // bugünkü gerçekleşimi çoktan geçmiştir: kalkış yarına taşınır.
  // Örn: 23:50'de 00:15 kalkışlı sefer → yarın 00:15 (25 dk sonra, aktif sefer).
  // Kural tek kaynaktır: nightRolloverDayOffset (istanbul-time).
  const baseDayOffset = serviceDate ? 0 : nightRolloverDayOffset(departureTime, accurateNow);

  // 0. Güvenlik Kontrolü: Kalkış ve varış aynı olamaz (örn: Büyükada -> Büyükada)
  if (!initialOrigin || !destination || initialOrigin.trim() === destination.trim()) {
    return {
      currentOrigin: initialOrigin || "",
      initialOrigin: initialOrigin || "",
      destination: destination || "",
      routeTitle: `${initialOrigin} → ${destination} Hattı`,
      currentDepartureTime: departureTime,
      currentDepartureTime12: departureTime,
      currentTargetIso: targetTimeIso,
      isDeparted: true,
      countdown: null,
      minutesUntilDeparture: null,
      status: "COMPLETED",
      isExpired: true,
      waypoints: [],
      activeChain: [],
      activeLegIndex: 0,
      underway: null,
      boardingDeadline: null
    };
  }

  // 0.5 SÜREKLİ / SIKLIKLI SERVİS (tek kayıt = bir pencere)
  // Bazı hatlarda resmî kaynak tek tek saat yayımlamıyor; yalnızca
  // "06:45 – 00:00 arası, her 10 dakikada bir" diyor. Böyle bir kayıt tek bir
  // kalkış gibi ele alınırsa kalkış saatinden hemen sonra "geçti" sayılır ve
  // listeden tamamen düşer; oysa servis gün boyu sürüyor. Bu yüzden kayıt,
  // pencere BİTENE kadar aktif kabul edilir. Pencere içinde geri sayım
  // gösterilmez (sonraki sefer saati resmî kaynakta yazılı değil).
  const buildDayIso = (dateStr: string, time: string, offset: number): string => {
    // offset NEGATİF olabilir (dün başlayıp bugün biten pencere). incrementDateStr
    // yalnızca ileri gittiği için takvim aritmetiği burada doğrudan yapılır.
    if (offset === 0) return `${dateStr}T${time}:00+03:00`;
    const [y, m, d] = dateStr.split("-").map(Number);
    const isoDate = new Date(Date.UTC(y, m - 1, d + offset))
      .toISOString()
      .slice(0, 10);
    return `${isoDate}T${time}:00+03:00`;
  };

  if (serviceWindowEnd && /^\d{2}:\d{2}$/.test(serviceWindowEnd)) {
    // Gece yarısını aşan pencerede (örn. 06:45–00:00) iki aday pencere var:
    // bugün başlayan ve dün başlayıp bugün biten. İkisi de denenir.
    const rollover = compareHhmm(serviceWindowEnd, departureTime) < 0 ? 1 : 0;
    for (const offset of [baseDayOffset, baseDayOffset - 1]) {
      const startMs = new Date(
        buildDayIso(todayIsoDate, departureTime, offset)
      ).getTime();
      const endIso = buildDayIso(
        todayIsoDate,
        serviceWindowEnd,
        offset + rollover
      );
      const endMs = new Date(endIso).getTime();
      if (accurateNow < startMs || accurateNow > endMs) continue;

      const [hh, mm] = departureTime.split(":");
      const hNum = parseInt(hh, 10);
      const isPm = hNum >= 12;
      const h12 = hNum % 12 === 0 ? 12 : hNum % 12;

      return {
        currentOrigin: initialOrigin,
        initialOrigin,
        destination,
        routeTitle: `${initialOrigin} → ${destination} Hattı`,
        currentDepartureTime: departureTime,
        currentDepartureTime12: `${h12}:${mm} ${isPm ? "PM" : "AM"}`,
        currentTargetIso: endIso,
        isDeparted: false,
        countdown: null,
        minutesUntilDeparture: null,
        status: "ON_TIME",
        isExpired: false,
        waypoints: [
          { name: initialOrigin, time: departureTime, state: "CURRENT", isOrigin: true, isDestination: false },
          { name: destination, time: serviceWindowEnd, state: "UPCOMING", isOrigin: false, isDestination: true },
        ],
        activeChain: [],
        activeLegIndex: 0,
        underway: null,
        boardingDeadline: null
      };
    }
    // Pencere dışındayız (servis saatleri arası). Kayıt yine de gizlenmez;
    // aşağıdaki normal akış ilk kalkışa geri sayım üretir — o saat de resmî
    // kaynakta yazılı olduğu için uydurma değildir.
  }

  // 1. Build chronological waypoints with proper midnight rollover.
  // Bir durak saati bir öncekinden ERKENSE (örn. 23:45 kalkış → 00:10 varış)
  // o durak/varış ertesi güne aittir ve `dayOffset` artırılır.
  const buildWaypoint = (name: string, time: string, dayOffset: number): WaypointItem => {
    let isoDate = todayIsoDate;
    for (let d = 0; d < dayOffset; d++) isoDate = incrementDateStr(isoDate);
    const iso = `${isoDate}T${time}:00+03:00`;
    return {
      name,
      time,
      targetTimeMs: new Date(iso).getTime(),
      targetTimeIso: iso
    };
  };

  const allWaypoints: WaypointItem[] = [];
  let dayOffset = baseDayOffset;

  // Kalkış noktası
  const pushWaypoint = (name: string, time: string) => {
    const prev = allWaypoints[allWaypoints.length - 1];
    if (prev && compareHhmm(time, prev.time) < 0) {
      dayOffset += 1;
    }
    allWaypoints.push(buildWaypoint(name, time, dayOffset));
  };

  pushWaypoint(initialOrigin.trim(), departureTime);

  // Ara duraklar: Sadece gerçek ara duraklar! Kalkış veya Varış ile aynı olamaz, ardışık mükerrer olamaz
  if (stops && stops.length > 0) {
    stops.forEach(st => {
      const cleanName = st.name.trim();
      if (cleanName === initialOrigin.trim() || cleanName === destination.trim()) {
        return; // Asla kalkış veya varış noktasını ara durak olarak ekleme!
      }
      const prev = allWaypoints[allWaypoints.length - 1];
      if (prev && prev.name.trim() === cleanName) {
        return; // Ardışık aynı durağı mükerrer ekleme!
      }
      pushWaypoint(cleanName, st.time);
    });
  }

  // Varış noktası
  let finalArrTime = arrivalTime;
  if (!finalArrTime) {
    const lastTime = allWaypoints[allWaypoints.length - 1].time;
    const [h, m] = lastTime.split(':').map(Number);
    const estMin = (m + ESTIMATED_TRAVEL_MIN_PER_HOP) % 60;
    const estHour = (h + Math.floor((m + ESTIMATED_TRAVEL_MIN_PER_HOP) / 60)) % 24;
    finalArrTime = `${String(estHour).padStart(2, '0')}:${String(estMin).padStart(2, '0')}`;
  }
  const lastWp = allWaypoints[allWaypoints.length - 1];
  if (!lastWp || lastWp.name.trim() !== destination.trim()) {
    pushWaypoint(destination.trim(), finalArrTime);
  }

  const numLegs = allWaypoints.length - 1; // Number of departure stations (excluding final destination arrival)

  // 1.5 Canlı seyir tespiti: kalkış saati geçen ama varış saati gelmemiş segment.
  // Seyir süresi en fazla ESTIMATED_TRAVEL_MIN_PER_HOP; kalan süre iskelede beklemedir.
  let underway: UnderwaySegment | null = null;
  for (let k = 0; k < numLegs; k++) {
    const a = allWaypoints[k];
    const b = allWaypoints[k + 1];
    if (!a || !b) break;
    if (accurateNow >= a.targetTimeMs && accurateNow < b.targetTimeMs) {
      const spanMs = Math.min(b.targetTimeMs - a.targetTimeMs, ESTIMATED_TRAVEL_MIN_PER_HOP * 60000);
      const arrivalMs = a.targetTimeMs + spanMs;
      const ratio = spanMs > 0 ? Math.min(1, Math.max(0, (accurateNow - a.targetTimeMs) / spanMs)) : 1;
      const minutesToArrival = Math.max(0, Math.ceil((arrivalMs - accurateNow) / 60000));
      underway = {
        fromIndex: k,
        toIndex: k + 1,
        fromName: a.name,
        toName: b.name,
        ratio,
        minutesToArrival,
        isApproaching: minutesToArrival > 0 && minutesToArrival <= 3,
        hasArrived: ratio >= 1
      };
      break;
    }
  }

  // 2. Find active leg
  // Show each departure only until its scheduled departure time.
  for (let i = 0; i < numLegs; i++) {
    const leg = allWaypoints[i];

    // GÜVENLİK KURALI: Kalkış bacağı asla varış noktası olamaz (X -> X engeli)!
    if (leg.name.trim() === destination.trim()) {
      continue;
    }

    const diff = leg.targetTimeMs - accurateNow;

    // Once the scheduled time passes, this departure is no longer shown.
    if (diff > 0) {
      if (leg.name.trim() === destination.trim()) {
        continue;
      }
      // THIS LEG IS CURRENTLY ACTIVE!
      let countdown: string | null = null;
      let status: TripStatus = "ON_TIME";

      if (diff <= LIVE_COUNTDOWN_WINDOW_MS) {
        // Live countdown window before departure: Show Live Countdown MM:SS
        const m = Math.floor(diff / 60000);
        const s = Math.floor((diff % 60000) / 1000);
        countdown = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
        status = diff <= BOARDING_THRESHOLD_MS ? "BOARDING" : "DEPARTING_SOON";
      } else {
        // Beyond the live countdown window: Normal "ZAMANINDA"
        status = "ON_TIME";
      }

      // Whole minutes until departure (ceil); null once departed
      const minutesUntilDeparture = diff > 0 ? Math.ceil(diff / 60000) : null;

      // Format 12-hour time
      const [hh, mm] = leg.time.split(':');
      const hNum = parseInt(hh, 10);
      const isPm = hNum >= 12;
      const h12 = hNum % 12 === 0 ? 12 : hNum % 12;
      const dep12 = `${h12}:${mm} ${isPm ? 'PM' : 'AM'}`;

      // Build waypoints view with Metro / Marmaray progressive states
      const waypointsView: DynamicWaypointView[] = allWaypoints.map((wp, idx) => {
        let state: "COMPLETED" | "CURRENT" | "UPCOMING" = "UPCOMING";
        if (idx < i) {
          state = "COMPLETED"; // Green checkmark (completed)
        } else if (idx === i) {
          state = "CURRENT";   // Glowing / active target
        } else {
          state = "UPCOMING";  // Standard upcoming pill
        }
        return {
          name: wp.name,
          time: wp.time,
          state,
          isOrigin: idx === 0,
          isDestination: idx === allWaypoints.length - 1
        };
      });

      const activeChain: DynamicWaypointView[] = waypointsView.slice(i).map((wp, cIdx, arr) => ({
        ...wp,
        isOrigin: cIdx === 0,
        isDestination: cIdx === arr.length - 1
      }));

      return {
        currentOrigin: leg.name,
        initialOrigin,
        destination,
        routeTitle: `${leg.name} → ${destination} Hattı`,
        currentDepartureTime: leg.time,
        currentDepartureTime12: dep12,
        currentTargetIso: leg.targetTimeIso,
        isDeparted: false,
        countdown,
        minutesUntilDeparture,
        status,
        isExpired: false,
        waypoints: waypointsView,
        activeChain,
        activeLegIndex: i,
        underway,
        boardingDeadline: resolveBoardingDeadline(leg.targetTimeMs, accurateNow)
      };
    }
  }

  // If every departure leg has passed, remove the trip immediately.
  // The trip is expired and will be automatically removed from the screen!
  const finalWaypointsView: DynamicWaypointView[] = allWaypoints.map((wp, cIdx, arr) => ({
    name: wp.name,
    time: wp.time,
    state: "COMPLETED",
    isOrigin: cIdx === 0,
    isDestination: cIdx === arr.length - 1
  }));

  const lastLeg = (numLegs > 0 && allWaypoints[numLegs - 1]) ? allWaypoints[numLegs - 1] : allWaypoints[0];
  const fallbackOrigin = lastLeg?.name || initialOrigin;
  return {
    currentOrigin: fallbackOrigin,
    initialOrigin,
    destination,
    routeTitle: `${fallbackOrigin} → ${destination} Hattı`,
    currentDepartureTime: lastLeg?.time || departureTime,
    currentDepartureTime12: lastLeg?.time || departureTime,
    currentTargetIso: lastLeg?.targetTimeIso || targetTimeIso,
    isDeparted: false,
    countdown: null,
    minutesUntilDeparture: null,
    status: "COMPLETED",
    isExpired: true, // EXPIRED: Will be automatically removed from the list!
    waypoints: finalWaypointsView,
    activeChain: [],
    activeLegIndex: numLegs,
    underway: null,
    boardingDeadline: null
  };
}

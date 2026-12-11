import { OFFICIAL_SCHEDULES_DATA, RawOfficialTrip } from '../data/official-schedules';
import type { ScheduleCardDto, SchedulesResponse, TripStatus } from '@/lib/types/schedule';
import { checkTurkishHoliday } from '@/lib/utils/holiday-calendar';
import { getIstanbulParts, istanbulIsoFor, nightRolloverDayOffset } from '@/lib/utils/istanbul-time';
import { sanitizeTripTiming } from '@/lib/utils/timetable-integrity';
import { normalizePierName } from '@/lib/data/piers';
import { getOperatorRecord } from '@/lib/data/operator-registry';
import { resolveTripFreshness } from '@/lib/utils/data-freshness';
import { classifyTrip } from '@/lib/utils/schedule-category';
import { isOfficialAnnouncementUrl, isVerificationFresh } from '@/lib/utils/announcement-evidence';
import { readRuntimeTariffs } from '@/lib/agents/runtime-feed';

/**
 * Returns current Istanbul time components (UTC+3)
 */
export function getIstanbulTime(nowMs: number = Date.now()) {
  const now = new Date(nowMs);

  // Tek kaynak: `getIstanbulParts`. Burada ayrı bir Intl formatter tutmak
  // `hour12: false` → `h24` hatasını kopyalıyordu; gece yarısı saat 24
  // okunduğunda gün türü (hafta içi/Cumartesi/Pazar) yanlış hesaplanabilirdi.
  const parts = getIstanbulParts(nowMs);
  const year = parts.year;
  const month = parts.month;
  const day = parts.day;
  const hour = parts.hour;
  const minute = parts.minute;

  // Day of week in Istanbul (0 = Sun, 1 = Mon, ..., 6 = Sat)
  const dayOfWeek = parts.dayOfWeek;
  const isSaturday = dayOfWeek === 6;
  const isSunday = dayOfWeek === 0;
  const isWeekend = isSaturday || isSunday;

  // Formatted date in Turkish
  const dateFormatter = new Intl.DateTimeFormat('tr-TR', {
    timeZone: 'Europe/Istanbul',
    weekday: 'long',
    month: 'long',
    day: 'numeric'
  });

  const holiday = checkTurkishHoliday(year, month, day);
  const isHoliday = holiday.isHoliday;

  return {
    year,
    month,
    day,
    hour,
    minute,
    /** Istanbul gün numarası (JS): 0=Pazar … 6=Cumartesi. */
    dayOfWeek,
    isSaturday,
    isSunday,
    isWeekend,
    isHoliday,
    holidayName: holiday.name,
    serverTimeIso: now.toISOString(),
    serverDateFormatted: dateFormatter.format(now)
  };
}

/** Istanbul gün numarası: 1=Pazartesi … 7=Pazar (JS 0=Pazar). */
function toIsoWeekday(dayOfWeek: number): number {
  return dayOfWeek === 0 ? 7 : dayOfWeek;
}

export function checkTripRunsOnDay(
  trip: RawOfficialTrip,
  ist: { isSunday: boolean; isHoliday: boolean; isSaturday: boolean; isoWeekday: number }
): {
  runsToday: boolean;
  runsWeekday: boolean;
  runsSaturday: boolean;
  runsSunday: boolean;
} {
  /**
   * GÜN LİSTESİ (`runsOnWeekdays`): resmî tarife "hafta içi yalnızca Cuma"
   * gibi, gün bayraklarıyla anlatılamayan bir kısıt taşıyorsa tek doğru
   * gösterim budur. Bayraklar türetilir; hiçbir gün uydurulmaz.
   */
  if (trip.runsOnWeekdays && trip.runsOnWeekdays.length > 0) {
    const days = trip.runsOnWeekdays;
    const effectiveDay = ist.isHoliday && !trip.sourceVoyageId ? 7 : ist.isoWeekday;
    return {
      runsToday: days.includes(effectiveDay),
      runsWeekday: days.some((d) => d >= 1 && d <= 5),
      runsSaturday: days.includes(6),
      runsSunday: days.includes(7),
    };
  }

  const runsWeekday = trip.runsWeekday !== undefined ? trip.runsWeekday : !trip.isWeekendOnly;
  const runsSaturday = trip.runsSaturday !== undefined ? trip.runsSaturday : !trip.isWeekdayOnly;
  const runsSunday = trip.runsSunday !== undefined ? trip.runsSunday : !trip.isWeekdayOnly;

  let runsToday: boolean;
  if (ist.isSunday || ist.isHoliday) {
    runsToday = runsSunday;
  } else if (ist.isSaturday) {
    runsToday = runsSaturday;
  } else {
    runsToday = runsWeekday;
  }

  return { runsToday, runsWeekday, runsSaturday, runsSunday };
}

export function hasTariffEvidence(trip: Pick<RawOfficialTrip, "operator" | "sourceUrl" | "verifiedAt" | "publicationStatus">, nowMs: number): boolean {
  if (trip.publicationStatus === "QUARANTINED") return false;
  const stamp = trip.verifiedAt;
  if (!stamp || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(stamp)) return false;
  const instant = Date.parse(stamp);
  const datePart = stamp.slice(0, 10);
  const calendarDate = new Date(datePart + "T00:00:00Z");
  if (!Number.isFinite(calendarDate.getTime()) || calendarDate.toISOString().slice(0, 10) !== datePart) return false;
  if (!Number.isFinite(instant) || instant > nowMs) return false;
  const url = URL.canParse(trip.sourceUrl ?? "") ? new URL(trip.sourceUrl!) : null;
  const operator = getOperatorRecord(trip.operator);
  if (!url || !operator || url.protocol !== "https:" || url.username || url.password || url.port || url.pathname === "/") return false;
  return isOfficialAnnouncementUrl(trip.operator, url.href);
}

/**
 * Builds schedule DTOs for the current day and tags day-type availability
 * so users can also inspect Weekday / Saturday / Sunday-Holiday timetables.
 */
export async function getLiveOrOfficialSchedules(options?: {
  /**
   * Değerlendirme anı (ms). Varsayılan `Date.now()` üretim davranışıdır.
   * Saat enjekte edilebilir olduğunda tazelik kapısı takvimden bağımsız
   * doğrulanabilir (aksi halde "FRESH" iddiası 2 gün sonra kendiliğinden
   * "AGING" olur ve test zamanla kırılır).
   */
  nowMs?: number;
}): Promise<SchedulesResponse> {
  const nowMs = options?.nowMs ?? Date.now();
  const ist = getIstanbulTime(nowMs);
  const yearStr = ist.year;
  const monthStr = String(ist.month).padStart(2, '0');
  const dayStr = String(ist.day).padStart(2, '0');
  const today = `${yearStr}-${monthStr}-${dayStr}`;
  const runtime = options?.nowMs === undefined ? await readRuntimeTariffs(nowMs) : null;
  // Üretimde paylaşılan yayın okunamazsa eski derleme/snapshot tekrar güncel sayılmaz.
  // Sabit zaman enjeksiyonu yalnız yerel denetim ve mevcut test sözleşmesi içindir.
  const allTrips = runtime?.trips ?? (options?.nowMs !== undefined || process.env.NODE_ENV === "test" ? OFFICIAL_SCHEDULES_DATA : []);

  // 1. Sanitize: veri kaynağındaki bozuk kayıtları temizle
  //   - departureTime "HH:mm" formatında değilse kayıt atlanır
  //   - origin/destination placeholder metin taşıyorsa atlanır (örn: "Sadece Hafta İçi...")
  //   - varış/durak saatleri mantık denetiminden geçer (lib/utils/timetable-integrity):
  //     varış kalkıştan önceyse veya duraklar geriye gidiyorsa o alan YAYIMLANMAZ.
  //     Eski "17:00'den sonraysa gece yarısıdır" varsayımı kaldırıldı; saat
  //     tahmini yapılmaz, "doğrulanamadı" denir.
  const sanitizedTrips: RawOfficialTrip[] = allTrips
    .filter(trip => /^\d{2}:\d{2}$/.test(trip.departureTime))
    .filter(trip =>
      !trip.origin.includes('...') && !trip.destination.includes('...')
      && !trip.origin.includes('Sadece') && !trip.destination.includes('Sadece')
      // SIFIR HATA: Kalkış ve varış noktası aynı olan (örn: Büyükada -> Büyükada) geçersiz seferler elenir
      && trip.origin.trim() !== trip.destination.trim()
    )
    .map(trip => {
      // Ara durak temizliği: stops içinde kalkış veya varış iskelesiyle aynı isimde olanlar temizlenir
      // İSKELE ADI NORMALİZASYONU (tek ingest noktası): kaynaklar büyük harfli
      // ad getirse bile (HEYBELİADA / KABATAŞ / SİRKECİ) filtrede tek kanonik
      // ada çevrilir. Bilinmeyen ad AYNEN korunur; tahminle eşleme yapılmaz.
      const canonOrigin = normalizePierName(trip.origin);
      const canonDestination = normalizePierName(trip.destination);
      const cleanedStops = trip.stops
        ?.map((st) => ({ ...st, name: normalizePierName(st.name) }))
        .filter(
          st => st.name.trim() !== canonOrigin.trim() && st.name.trim() !== canonDestination.trim()
        );
      const timing = sanitizeTripTiming({
        departureTime: trip.departureTime,
        arrivalTime: trip.arrivalSource === "derived" ? undefined : trip.arrivalTime,
        stops: cleanedStops && cleanedStops.length > 0 ? cleanedStops : undefined,
      });
      return {
        ...trip,
        arrivalTime: timing.arrivalTime,
        stops: timing.stops,
        stopsUnverified: timing.stopsUnverified ?? trip.stopsUnverified,
        origin: canonOrigin,
        destination: canonDestination,
      };
    });

  // Conflicting versions of the same operator record require review.
  const signatures = new Map<string, string>();
  const conflicts = new Set<string>();
  const assessedTrips = sanitizedTrips.map((trip) => {
    const key = JSON.stringify([trip.operator, trip.id]);
    const { verifiedAt } = trip;
    const signature = JSON.stringify(trip);
    const previous = signatures.get(key);
    if (previous !== undefined && previous !== signature) conflicts.add(key);
    signatures.set(key, signature);
    const freshness = resolveTripFreshness(verifiedAt, nowMs);
    const periodValid = (!trip.effectiveFrom || today >= trip.effectiveFrom) && (!trip.effectiveUntil || today <= trip.effectiveUntil);
    const dateValid = !trip.serviceDate || trip.serviceDate >= today;
    return { trip, key, freshness, verified: hasTariffEvidence(trip, nowMs) && periodValid && dateValid && Boolean(classifyTrip(trip)) };
  });
  const publishedTrips = assessedTrips.filter(
    (entry) => entry.verified && !entry.freshness.isExpired && !conflicts.has(entry.key),
  );
  const expiredCount = assessedTrips.filter((entry) => entry.verified && entry.freshness.isExpired).length;

  const schedules: ScheduleCardDto[] = publishedTrips.map(({ trip: rawTrip, freshness }) => {
    const dayFlags = checkTripRunsOnDay(rawTrip, { ...ist, isoWeekday: toIsoWeekday(ist.dayOfWeek) });
    const trip = rawTrip;
    const [hh, mm] = trip.departureTime.split(':');

    const resolvedPrice = trip.priceSource === "official-operator" ? trip.price : "—";
    const priceSource = trip.priceSource === "official-operator" ? "official-operator" as const : "unknown" as const;

    // Gece seferi (00:00-04:59 kalkış) akşam saatlerinde (20:00+) görüntülenirken
    // kalkış yarına taşınır: 23:50'de 00:15 seferi "GİTTİ" değil "yaklaşan" olur.
    // Kural tek kaynaktır: nightRolloverDayOffset (istanbul-time).
    const targetIso =
      (trip.serviceDate ? `${trip.serviceDate}T${hh}:${mm}:00+03:00` : istanbulIsoFor(trip.departureTime, nowMs, nightRolloverDayOffset(trip.departureTime, nowMs) === 1)) ??
      `${yearStr}-${monthStr}-${dayStr}T${hh}:${mm}:00+03:00`;
    const targetTimeMs = new Date(targetIso).getTime();
    const diff = targetTimeMs - nowMs;

    let status: TripStatus = 'ON_TIME';
    let progress = 0;
    const delayText: string | undefined = undefined;

    if (diff < -15 * 60000) {
      status = 'COMPLETED';
      progress = 100;
    } else if (diff <= 0) {
      status = 'IN_TRANSIT';
      progress = 50;
    } else if (diff <= 10 * 60000) {
      status = 'BOARDING';
      progress = 15;
    } else if (diff <= 30 * 60000) {
      status = 'DEPARTING_SOON';
      progress = 5;
    } else {
      status = 'ON_TIME';
      progress = 0;
    }

    // 12-hour formatted time for display
    const hNum = parseInt(hh, 10);
    const mNum = parseInt(mm, 10);
    const isPm = hNum >= 12;
    const h12 = hNum % 12 === 0 ? 12 : hNum % 12;
    const dep12 = `${h12}:${String(mNum).padStart(2, '0')} ${isPm ? 'PM' : 'AM'}`;

    if (trip.operationalStatus === "CANCELLED" && trip.serviceDate === today && isVerificationFresh(trip.operationalCheckedAt, nowMs)) status = "CANCELLED";
    return {
      id: trip.id,
      origin: trip.origin,
      destination: trip.destination,
      operator: trip.operator,
      routeTitle: `${trip.origin} - ${trip.destination} Hattı`,
      departureTime: trip.departureTime,
      departureTime12: dep12,
      status,
      delayText,
      targetTimeIso: targetIso,
      platform: trip.platformSource === "official" ? trip.platform : "",
      platformSource: trip.platformSource ?? "unknown",
      price: resolvedPrice,
      priceSource,
      progress,
      category: classifyTrip(trip),
      serviceDate: trip.serviceDate,
      validityKind: trip.validityKind,
      effectiveFrom: trip.effectiveFrom,
      effectiveUntil: trip.effectiveUntil,
      operationalCheckedAt: trip.operationalCheckedAt,
      operationalStatus: trip.operationalStatus,
      stops: !trip.stopsUnverified && trip.stops && trip.stops.length > 0 ? trip.stops : undefined,
      stopsUnverified: trip.stopsUnverified || undefined,
      arrivalTime: trip.arrivalTime,
      derivedArrivalTime: trip.derivedArrivalTime,
      arrivalSource: trip.arrivalSource ?? (trip.arrivalTime ? "official" : "unknown"),
      isContinuous: trip.isContinuous || undefined,
      continuousUntil: trip.continuousUntil,
      serviceFrequencyLabel: trip.serviceFrequencyLabel,
      serviceNote: trip.serviceNote,
      serviceWindows: trip.serviceWindows,
      lineName: trip.lineName,
      runsToday: dayFlags.runsToday && (!trip.serviceDate || trip.serviceDate === today),
      runsWeekday: dayFlags.runsWeekday,
      runsSaturday: dayFlags.runsSaturday,
      runsSunday: dayFlags.runsSunday,
      runsOnWeekdays: rawTrip.runsOnWeekdays,
      sourceUrl: rawTrip.sourceUrl,
      verifiedAt: freshness.verifiedAt ?? undefined,
      freshnessLevel: freshness.level,
    };
  });

  // 3. Sort chronologically by resolved target time
  // (gece yarısı yarına taşınan seferler 23:xx'den sonra sıralanır)
  schedules.sort((a, b) =>
    (a.targetTimeIso ?? a.departureTime).localeCompare(b.targetTimeIso ?? b.departureTime)
  );

  const dated = publishedTrips
    .map((x) => x.freshness.verifiedAt)
    .filter((v): v is string => Boolean(v))
    .sort();
  const oldestVerifiedAt = dated[0] ?? null;
  const newestVerifiedAt = dated[dated.length - 1] ?? null;

  return {
    serverTimeIso: ist.serverTimeIso,
    serverDateFormatted: ist.serverDateFormatted,
    schedules,
    dataQuality: {
      totalCount: assessedTrips.length,
      publishedCount: schedules.length,
      expiredCount,
      undatedCount: assessedTrips.length - schedules.length - expiredCount,
      oldestVerifiedAt,
      newestVerifiedAt,
    },
  };
}

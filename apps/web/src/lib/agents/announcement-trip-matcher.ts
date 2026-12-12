/**
 * DUYURU → SEFER EŞLEŞTİRİCİ
 *
 * Bir duyuru başlığı/gövdesindeki bilgileri (operatör, iskele, saat,
 * iptal/düzenleme kelimeleri) gerçek tarife kayıtlarıyla eşleştirip
 * uygulamaya işlenebilir `TripDisruption` üretir.
 *
 * Bu katman VERİ ÜRETMEZ: yalnızca var olan gerçek sefer kayıtlarını
 * resmi duyuruya bağlar. Eşleşme yoksa boş dizi döner (uydurma yok).
 */

import { hasAnnouncementEvidence } from "@/lib/utils/announcement-evidence";
import { isAnnouncementCurrent } from "@/lib/utils/announcement-filter";
import { classifyOperationalEffect, isWholeTripCancellation, operationalText } from "@/lib/utils/operational-effect";
import { checkTripRunsOnDay, getIstanbulTime, hasTariffEvidence } from "@/lib/agents/timetable-engine";
import { resolveTripFreshness } from "@/lib/utils/data-freshness";
import { toTrDate } from "@/lib/utils/istanbul-date";
import type { RawOfficialTrip } from "@/lib/data/official-schedules";
import { OFFICIAL_SCHEDULES_DATA } from "@/lib/data/official-schedules";
import { normalizePierName } from "@/lib/agents/scraper-agent";
import type {
  OperatorAnnouncement,
  TripDisruption,
  DisruptionKind,
} from "@/lib/types/announcement";

/** Bilinen İstanbul iskeleleri / rota adları (eşleştirme için) */
const KNOWN_PIERS = [
  "Kadıköy", "Eminönü", "Karaköy", "Beşiktaş", "Üsküdar", "Kabataş", "Bostancı",
  "Heybeliada", "Büyükada", "Burgazada", "Kınalıada", "Kartal", "Yalova", "Moda",
  "Sirkeci", "Harem", "Bebek", "Ortaköy", "Arnavutköy", "Sarıyer", "Rumeli Kavağı",
  "Anadolu Kavağı", "Adalar", "Boğaz", "Haliç", "Maltepe", "Pendik", "Yenikapı",
  "Bakırköy", "Avcılar", "Balat", "Eyüp", "Beykoz", "Çengelköy", "Küçüksu",
];

const TIME_RE_G = /\b([01]\d|2[0-3]):[0-5]\d\b/g;

const ISLAND_PIERS = ["heybeliada", "buyukada", "burgazada", "kinaliada", "adalar"];

/** Sefer Adalar hattında mı? (uğrak/origin/destination veya kategori) */
function isIslandTrip(trip: (typeof OFFICIAL_SCHEDULES_DATA)[number]): boolean {
  if (trip.category === "ADALAR") return true;
  return [trip.origin, ...(!trip.stopsUnverified ? trip.stops?.map((s) => s.name) ?? [] : []), trip.destination]
    .map(normalizePierName)
    .some((t) => ISLAND_PIERS.includes(t));
}

/** "İptal Seferler:" listesindeki hat satırı formatı (harf, boşluk ve tire) */
const ROUTE_LINE_RE = /^[A-Za-zÇĞİÖŞÜçğıöşü][A-Za-zÇĞİÖŞÜçğıöşü\s-]{2,80}$/;

/**
 * Duyuru gövdesindeki "İptal Seferler:" bölümünü satır satır hat zincirlerine
 * ayırır. Her zincir normalize edilmiş iskele token'larıdır
 * (örn. "Maltepe-Büyükada-Heybeliada-Burgazada-Kınalıada" →
 *  ["maltepe","buyukada","heybeliada","burgazada","kinaliada"]).
 * Bu bölüm yoksa boş dizi döner (eski tip duyurularda iskele/saat sezgisi kullanılır).
 */
export function extractCancelledRouteChains(body?: string): string[][] {
  if (!body) return [];
  const lines = body.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const startIdx = lines.findIndex((l) => normalizePierName(l).startsWith("iptalseferler"));
  if (startIdx === -1) return [];
  const chains: string[][] = [];
  for (const line of lines.slice(startIdx + 1)) {
    // Liste bitti: tablo başlığı veya sayı içeren satır gelirse dur
    if (/\d/.test(line) || !ROUTE_LINE_RE.test(line)) break;
    const tokens = line
      .split("-")
      .map((t) => normalizePierName(t))
      .filter((t) => t.length >= 3);
    if (tokens.length >= 2) chains.push(tokens);
  }
  return chains;
}

/** Seferin iskele imzası: kalkış + uğraklar + varış (normalize) */
function tripSignatureTokens(trip: (typeof OFFICIAL_SCHEDULES_DATA)[number]): string[] {
  return [trip.origin, ...(!trip.stopsUnverified ? trip.stops?.map((s) => s.name) ?? [] : []), trip.destination]
    .map((n) => normalizePierName(n))
    .filter((n) => n.length >= 3);
}

/**
 * Sefer ↔ iptal edilen hat zinciri eşleşmesi (deterministik):
 *  - Seferin TÜM iskeleleri zincirde geçiyorsa eşleşir
 *    (örn. Maltepe→Heybeliada ⊂ Maltepe-Büyükada-Heybeliada-Burgazada-Kınalıada)
 *  - veya zincirin tüm iskeleleri seferin güzergâhında geçiyorsa (uçlar hizalı;
 *    iki yön kabul) eşleşir (örn. "Üsküdar-Aşiyan" ⊂ Üsküdar→Anadolu Hisarı→Aşiyan).
 * Kısmi/tesadüfi iskele kesişimi eşleşme SAYILMAZ (yanlış iptal işaretlenmez).
 */
function tripMatchesCancelledChain(
  trip: (typeof OFFICIAL_SCHEDULES_DATA)[number],
  chain: string[]
): boolean {
  const sig = tripSignatureTokens(trip);
  if (sig.length < 2 || chain.length < 2) return false;
  const ordered = (part:string[],whole:string[]) => {
    let position=-1;
    return part.every(token => { position=whole.indexOf(token,position+1); return position>=0; });
  };
  if (ordered(sig,chain) || ordered(sig,[...chain].reverse())) return true;
  if (chain.every((t) => sig.includes(t))) {
    const forward = chain[0] === sig[0] && chain[chain.length - 1] === sig[sig.length - 1];
    const reverse = chain[0] === sig[sig.length - 1] && chain[chain.length - 1] === sig[0];
    if ((forward && ordered(chain,sig)) || (reverse && ordered([...chain].reverse(),sig))) return true;
  }
  return false;
}

function pierMentions(announcement: OperatorAnnouncement): string[] {
  const text = `${announcement.title ?? ""} ${announcement.body ?? ""}`;
  const norm = normalizePierName(text);
  return KNOWN_PIERS.filter((p) => norm.includes(normalizePierName(p)));
}

/**
 * Bölge/tur adları TEK bir iskele değildir.
 *
 * NEDEN: "Boğaz Turu" iptali duyurulduğunda `pierMentions` "Boğaz"ı da iskele
 * sanıp güzergâhında "Boğaz" geçen TÜM seferleri (437 kayıt) eşleştiriyordu.
 * Bu kayıtlar UNCERTAIN olduğu için karta "iptal" yazmıyordu ama yükün
 * neredeyse tamamı işe yaramaz eşleşmeydi ve Adalar istisnası devreye
 * girdiğinde yanlış iptal riski taşıyordu.
 */
const REGION_TOKENS = new Set(["boğaz", "bogaz", "haliç", "halic", "adalar"]);

function isRegionToken(name: string): boolean {
  return REGION_TOKENS.has(normalizePierName(name).toLocaleLowerCase("tr"));
}

function timeMentions(announcement: OperatorAnnouncement): string[] {
  const text = `${announcement.title ?? ""} ${announcement.body ?? ""}`;
  return Array.from(new Set([...text.matchAll(TIME_RE_G)].map((m) => m[0])));
}

/** Dated timetable lines are independent. Never pool their piers or times. */
function matchDatedRows(announcement: OperatorAnnouncement, trips: readonly RawOfficialTrip[], nowMs: number): TripDisruption[] | undefined {
  const lines = (announcement.body ?? "").split(/\r?\n/);
  const datedRows = lines.flatMap((line) => {
    const match = line.trim().match(/^(\d{2})\.(\d{2})\.(\d{4})\s+(\d{2})[:.]([0-5]\d)\s+(.+)$/);
    return match ? [match] : [];
  });
  if (!datedRows.length) return undefined;
  const istanbul = getIstanbulTime(nowMs);
  const weekday = istanbul.dayOfWeek || 7;

  return datedRows.flatMap(([, day, month, year, hour, minute, route]) => {
    const date = `${year}-${month}-${day}`;
    const dateValue = new Date(`${date}T00:00:00Z`);
    if (!Number.isFinite(dateValue.getTime()) || dateValue.toISOString().slice(0,10) !== date || Number(hour) > 23) return [];
    const validDate = `${day}.${month}.${year}`;
    if (validDate !== toTrDate(nowMs)) return [];
    const endpoints = route.split(/\s*[-–—→]\s*/);
    if (endpoints.length < 2) return [];
    const origins = endpoints[0].split("/").map(normalizePierName);
    const destinations = endpoints.slice(1).flatMap((stop) => stop.split("/").map(normalizePierName));
    const matches = trips.filter((trip) => (!trip.serviceDate || trip.serviceDate === date) &&
      origins.includes(normalizePierName(trip.origin)) && destinations.includes(normalizePierName(trip.destination)) &&
      trip.departureTime === `${hour}:${minute}` && checkTripRunsOnDay(trip, {...istanbul,isoWeekday:weekday}).runsToday);
    const uniqueOrigin = new Set(matches.map((trip) => normalizePierName(trip.origin))).size === 1;
    return matches.map((trip) => ({
        operator: trip.operator, tripId: trip.id, kind: "CANCELLED" as const,
        announcementTitle: announcement.title, announcementId: announcement.id,
        checkedAt: announcement.checkedAt, sourceUrl: announcement.sourceUrl,
        reason: announcement.body, validDate,
        confidence: uniqueOrigin ? "CONFIRMED" as const : "UNCERTAIN" as const,
      }));
  });
}

function inferKind(type: OperatorAnnouncement["type"]): DisruptionKind {
  switch (type) {
    case "CANCELLATION":
    case "CANCELLED_TRIPS":
      return "CANCELLED";
    case "EXTRA_SERVICE":
      return "EXTRA";
    case "SCHEDULE_CHANGE":
      return "SCHEDULE_CHANGE";
    default:
      return "SCHEDULE_CHANGE";
  }
}

/**
 * Bir duyuruyu gerçek sefer kayıtlarıyla eşleştirir.
 * Eşleşme kuralları (tamamı deterministik):
 *  - operatör aynı olmalı
 *  - duyuruda geçen iskelelerden biri seferin origin/destination'ında olmalı
 *  - "iç hat/haliç/bostancı" gibi hat kelimeleri de katkı sağlar
 *  - saat geçiyorsa yakın saatli kayıtlar önceliklidir (mahalle eşleştirme)
 */
export function matchAnnouncementToTrips(
  announcement: OperatorAnnouncement,
  options: { nowMs?: number; trips?: readonly RawOfficialTrip[] } = {},
): TripDisruption[] {
  const nowMs = options.nowMs ?? Date.now();
  if (!hasAnnouncementEvidence(announcement) || !isAnnouncementCurrent(announcement, nowMs)) return [];
  const kind = inferKind(announcement.type);
  const rawText = [announcement.title, announcement.body].filter(Boolean).join(" ");
  const text = operationalText(rawText);
  const effect = classifyOperationalEffect(rawText);
  // Uğrak, rota değişikliği, yeniden başlama ve karışık açıklamalar bütün
  // seferi iptal etmez. Kaynak duyurusu detay ekranında aynen korunur.
  if (kind === "CANCELLED" && !isWholeTripCancellation(effect)) return [];
  if (effect === "RESUMED_SERVICE" || effect === "INFORMATION_ONLY") return [];
  const candidates = (options.trips ?? OFFICIAL_SCHEDULES_DATA).filter(trip =>
    trip.operator === announcement.operator && hasTariffEvidence(trip, nowMs) &&
    !resolveTripFreshness(trip.verifiedAt, nowMs).isExpired &&
    (!announcement.sourceVoyageId || (trip.operator === "İDO" && trip.sourceVoyageId === announcement.sourceVoyageId)));
  if (kind === "CANCELLED") {
    const datedMatches = matchDatedRows(announcement, candidates, nowMs);
    if (datedMatches !== undefined) return datedMatches;
  }
  const piers = pierMentions(announcement).filter(p => !isRegionToken(p));
  const times = timeMentions(announcement);
  const chains = extractCancelledRouteChains(announcement.body);
  const partial = /bazi|bir kisim|belirli sefer/.test(text);
  const wholeAdalar = /ada(?:lar)? sefer(?:lerimiz|leri|ler).*?(?:iptal|durdur|yapilmayacak)/.test(text) && !partial;
  const bothDirections = /karsilikli|her iki yon|gidis.*donus/.test(text);
  const minute = (s: string) => Number(s.slice(0,2))*60 + Number(s.slice(3,5));
  const timeMatches = (departure: string): boolean => {
    if (!times.length) return true;
    const dep = minute(departure);
    if (effect === "TIME_RANGE" && times.length === 2) {
      const [from,to] = times.map(minute);
      return from <= to ? dep >= from && dep <= to : dep >= from || dep <= to;
    }
    if (times.length === 1 && /itibaren/.test(text)) return dep >= minute(times[0]);
    return times.includes(departure);
  };
  return candidates.flatMap(trip => {
    if (!timeMatches(trip.departureTime)) return [];
    const chainMatch = chains.some(chain => tripMatchesCancelledChain(trip, chain));
    if (chains.length && !chainMatch) return [];
    const route = tripSignatureTokens(trip);
    const mentioned = piers.map(normalizePierName);
    const endpoints = mentioned.includes(normalizePierName(trip.origin)) && mentioned.includes(normalizePierName(trip.destination));
    const directionText = normalizePierName(announcement.body || announcement.title);
    const fromPos = directionText.indexOf(normalizePierName(trip.origin));
    const toPos = directionText.indexOf(normalizePierName(trip.destination));
    const forward = fromPos >= 0 && toPos > fromPos;
    const ada = wholeAdalar && isIslandTrip(trip);
    const exactRoute = endpoints && (forward || bothDirections);
    if (!chainMatch && !exactRoute && !ada && !mentioned.some(p => route.includes(p))) return [];
    // Saatli bir tablo başka satırın saatini/iskelesini taşıyabilir. Birden
    // fazla güzergâhlı serbest metin güvenle satırlara ayrılmadan kesinleşmez.
    const mixedRoutes = mentioned.length > 2 && times.length > 0 && !chainMatch;
    const confirmed = !partial && !mixedRoutes && (chainMatch || exactRoute || ada);
    return [{ operator: announcement.operator, tripId: trip.id, kind,
      announcementTitle: announcement.title, announcementId: announcement.id,
      checkedAt: announcement.checkedAt,
      sourceUrl: announcement.sourceUrl,
      reason: announcement.body, validDate: announcement.ongoing ? toTrDate(nowMs) : announcement.publishedAt,
      confidence: confirmed ? "CONFIRMED" as const : "UNCERTAIN" as const }];
  });
}

/** Duyuru kümesini tek geçişte eşleştirir */
export function matchAnnouncementsToTrips(
  announcements: OperatorAnnouncement[],
  options: { nowMs?: number; trips?: readonly RawOfficialTrip[] } = {},
): TripDisruption[] {
  const result: TripDisruption[] = [];
  for (const a of announcements) {
    result.push(...matchAnnouncementToTrips(a, options));
  }
  return result;
}

/** TripDisruption kümesini tripId → disruption haritasına çevirir (UI kolaylığı) */
export function indexDisruptionsByTrip(
  disruptions: TripDisruption[]
): Map<string, TripDisruption> {
  const map = new Map<string, TripDisruption>();
  for (const d of disruptions) {
    if (!map.has(d.tripId)) map.set(d.tripId, d);
  }
  return map;
}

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
  return [trip.origin, ...(trip.stops?.map((s) => s.name) ?? []), trip.destination]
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
  return [trip.origin, ...(trip.stops?.map((s) => s.name) ?? []), trip.destination]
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
  if (sig.every((t) => chain.includes(t))) return true;
  if (chain.every((t) => sig.includes(t))) {
    const forward = chain[0] === sig[0] && chain[chain.length - 1] === sig[sig.length - 1];
    const reverse = chain[0] === sig[sig.length - 1] && chain[chain.length - 1] === sig[0];
    if (forward || reverse) return true;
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
  announcement: OperatorAnnouncement
): TripDisruption[] {
  const kind = inferKind(announcement.type);
  const piers = pierMentions(announcement);
  const times = timeMentions(announcement);
  const opName = announcement.operator;
  // KULLANICI KURALI: resmî metin "adalar seferlerimiz ... iptal edilmiştir"
  // diyorsa TÜM Adalar seferleri kesin iptaldir (başlık yalnızca rotayı verir).
  const fullText = normalizePierName(
    `${announcement.title ?? ""} ${announcement.body ?? ""}`
  );
  const explicitAdalarCancel =
    fullText.includes("adalar") && fullText.includes("iptal");

  const candidates = OFFICIAL_SCHEDULES_DATA.filter((trip) => trip.operator === opName);

  if (candidates.length === 0) return [];

  // ÖNCELİK: "İptal Seferler:" hat listesi varsa yalnızca hat bazlı eşleştir.
  // (Sefer saatleri/iskeleleri tek tek sayılmadan TÜM hat iptal edilir; iskele
  // sezgisi bu duyurularda fazla geniş eşleşir.)
  if (announcement.type === "CANCELLATION" || announcement.type === "CANCELLED_TRIPS") {
    const chains = extractCancelledRouteChains(announcement.body);
    if (chains.length > 0) {
      return candidates
        .filter((trip) => chains.some((chain) => tripMatchesCancelledChain(trip, chain)))
        .map((trip) => ({
          operator: opName,
          tripId: trip.id,
          kind,
          announcementTitle: announcement.title,
          announcementId: announcement.id,
          reason: announcement.body,
          confidence: "CONFIRMED" as const,
        }));
    }
  }

  // Hiç iskele bilgisi yoksa genel duyuru: seferleri işaretlemek spekülatiftir → boş
  if (piers.length === 0) return [];

  /**
   * Bölge adı ("Boğaz", "Haliç", "Adalar") tek başına sefer iptali kanıtı
   * değildir. Somut iskele yoksa yalnızca "Adalar seferleri iptal" gibi açık
   * bir metin varsa Adalar hattı kesin iptal sayılır; aksi hâlde eşleşme yok.
   *
   * İPTAL DIŞI duyurularda (ek sefer, tarife değişikliği) bölge adı hâlâ
   * hattı belirtir: "Adalar Ek Seferi" gibi bir başlıkta somut iskele
   * beklemek eşleşmeyi tamamen kaybettirir. Bu durumda eşleşme üretilir ama
   * KESİN sayılmaz (confidence = UNCERTAIN); yalnızca açık "adalar ... iptal"
   * metni varken kesinleşir.
   */
  const isCancellation = kind === "CANCELLED";
  const concretePiers = piers.filter((p) => !isRegionToken(p));
  if (concretePiers.length === 0) {
    if (isCancellation && !explicitAdalarCancel) return [];
    const broadAda = piers.some((p) => normalizePierName(p) === "adalar");
    const broadHalic = piers.some((p) => normalizePierName(p) === "halic");
    return candidates
      .filter((trip) => {
        if (broadAda && isIslandTrip(trip)) return true;
        if (broadHalic && normalizePierName(trip.lineName ?? "").includes("halic")) {
          return true;
        }
        return false;
      })
      .map((trip) => ({
        operator: opName,
        tripId: trip.id,
        kind,
        announcementTitle: announcement.title,
        announcementId: announcement.id,
        reason: announcement.body,
        confidence:
          explicitAdalarCancel && isIslandTrip(trip)
            ? ("CONFIRMED" as const)
            : ("UNCERTAIN" as const),
      }));
  }

  const tripsOnPier: { trip: (typeof candidates)[0]; score: number }[] = [];

  for (const trip of candidates) {
    const routeText = normalizePierName(`${trip.origin}|${trip.destination}|${trip.lineName ?? ""}`);
    let score = 0;
    for (const p of concretePiers) {
      const pn = normalizePierName(p);
      if (routeText.includes(pn)) score += 2;
    }
    if (trip.lineName && normalizePierName(trip.lineName).includes("halic") && piers.some((p) => normalizePierName(p) === "halic")) {
      score += 2;
    }
    if (score > 0) {
      tripsOnPier.push({ trip, score });
    }
  }

  if (tripsOnPier.length === 0) return [];

  // Saat varsa: en yakın saatli kayıtları önceliklendir (spekülatif geniş eşleşmeyi daralt)
  if (times.length > 0) {
    for (const item of tripsOnPier) {
      const dep = item.trip.departureTime;
      const depMin = parseInt(dep.slice(0, 2), 10) * 60 + parseInt(dep.slice(3, 5), 10);
      let minGap = Infinity;
      for (const t of times) {
        const tMin = parseInt(t.slice(0, 2), 10) * 60 + parseInt(t.slice(3, 5), 10);
        minGap = Math.min(minGap, Math.abs(depMin - tMin));
      }
      // Saat farkı ≤ 60 dk altındaysa skor artır
      if (minGap <= 60) item.score += 3;
    }
  }

  tripsOnPier.sort((a, b) => b.score - a.score);
  const matched = tripsOnPier.slice(0, tripsOnPier.length); // tüm skorlu kayıtları işaretle

  return matched.map(({ trip }) => ({
    operator: opName,
    tripId: trip.id,
    kind,
    announcementTitle: announcement.title,
    announcementId: announcement.id,
    reason: announcement.body,
    // İskele/saat sezgisiyle kurulan bağ KESİN değildir: yolcuya "iptal"
    // diye sunulmadan önce belirsiz olarak işaretlenir (yanlış iptal önleme).
    // İSTİSNA: resmî metin Adalar seferlerinin tamamını açıkça iptal ediyorsa
    // Adalar hattındaki eşleşmeler kesindir.
    confidence:
      explicitAdalarCancel && isIslandTrip(trip)
        ? ("CONFIRMED" as const)
        : ("UNCERTAIN" as const),
  }));
}

/** Duyuru kümesini tek geçişte eşleştirir */
export function matchAnnouncementsToTrips(
  announcements: OperatorAnnouncement[]
): TripDisruption[] {
  const result: TripDisruption[] = [];
  for (const a of announcements) {
    result.push(...matchAnnouncementToTrips(a));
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

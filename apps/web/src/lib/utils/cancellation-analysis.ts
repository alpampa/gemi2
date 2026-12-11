/**
 * İPTAL ANALİZİ — duyuru maddesini DETERMİNİSTİK olarak sınıflandırır.
 *
 * NEDEN KURAL TABANLI (LLM DEĞİL): aynı metin her zaman aynı sonucu vermeli,
 * testle kilitlenebilmeli ve geri alınamaz bir iddia (yanlış "sefer iptal")
 * üretmemeli. Bu modül metin ÜRETMEZ; kaynak maddesini sınıflandırır ve
 * yalnızca kaynakta yazan bilgiyi etiketler.
 *
 * EN KRİTİK AYRIM: "Emirgan uğraması iptal" bir UĞRAK İPTALİDİR (STOP_SKIP);
 * seferin tamamı iptal değildir. Bu ayrım yapılmadığında yolcu çalışan bir
 * seferi iptal sanıyordu (02.12.2026 Şehir Hatları duyurusu).
 *
 * Saf fonksiyonlar: sunucu/istemci ayrımı yok, yan etki yok.
 */

import type { OperatorAnnouncement } from "@/lib/types/announcement";
import { isAnnouncementCurrent } from "@/lib/utils/announcement-filter";
import { extractCancellationItems, extractCancellationReason } from "@/lib/utils/announcement-bulletin";
import { isKnownPier, normalizePierName } from "@/lib/data/piers";
import { operatorSlug } from "@/lib/utils/operator-slug";

export type CancellationEffectKind =
  | "FULL_TRIP"
  | "ROUTE"
  | "STOP_SKIP"
  | "TIME_RANGE"
  | "ROUTE_CHANGE";

export type CancellationConfidence = "CONFIRMED" | "UNCERTAIN";

export interface CancellationEffect {
  kind: CancellationEffectKind;
  /** Kaynaktan birebir madde metni (değiştirilmez). */
  text: string;
  /** Uğrak iptalinde maddenin başındaki hat ifadesi (varsa). */
  routeText?: string;
  /** Yalnızca STOP_SKIP: iptal edilen uğraklar (kanonik iskele adı). */
  skippedStops: string[];
  /** Maddede geçen HH:mm saatleri (kaynakta yazıyorsa). */
  times: string[];
  /**
   * CONFIRMED: maddede somut bir çıpa var (uğrak / rota adı / saat).
   * UNCERTAIN: yalnızca "bazı seferler" gibi belirsiz ifade; yolcuya kesin
   * iptal olarak sunulmaz.
   */
  confidence: CancellationConfidence;
}

const TIME_RE_G = /\b([01]\d|2[0-3]):[0-5]\d\b/g;

const STOP_SKIP_RE = /uğra|ugra/i;
const ROUTE_CHANGE_RE =
  /(güzerg[âa]h|guzergah|iskele|kalkış iskelesi|kalkis iskelesi).{0,20}(değiş|degis)/i;
const TIME_RANGE_RE = /arasında|arasinda|aralığında|araliginda|saatleri arası/i;

/** Madde metnindeki HH:mm saatlerini sırayla (tekrarsız) döndürür. */
export function extractHhmmList(text: string): string[] {
  const found = text.match(TIME_RE_G) ?? [];
  return [...new Set(found)];
}

/**
 * Uğrak iptalinde iptal edilen iskeleleri çıkarır.
 *
 * "… seferlerinin Emirgan uğraması" → ["Emirgan"]. Yalnızca kanonik iskele
 * listesindeki adlar kabul edilir; tanınmayan ad uydurulmaz (boş dizi).
 */
interface StopMatch {
  name: string;
  /** İskele adının metindeki başlangıç indeksi (hat ön ekini kesmek için). */
  index: number;
}

function findStopMatches(text: string): StopMatch[] {
  const out: StopMatch[] = [];
  const re = /([A-Za-zÇĞİÖŞÜçğıöşü]+(?:\s+[A-Za-zÇĞİÖŞÜçğıöşü]+)?)\s+uğra/gi;
  for (const match of text.matchAll(re)) {
    const candidate = match[1].trim();
    const words = candidate.split(/\s+/);
    const attempts =
      words.length > 1 ? [candidate, words[words.length - 1]] : [candidate];
    for (const attempt of attempts) {
      if (!isKnownPier(attempt)) continue;
      const offset = attempt === candidate ? 0 : candidate.length - attempt.length;
      out.push({
        name: normalizePierName(attempt),
        index: (match.index ?? 0) + offset,
      });
      break;
    }
  }
  return out;
}

export function extractAffectedStops(text: string): string[] {
  const stops: string[] = [];
  for (const match of findStopMatches(text)) {
    if (!stops.includes(match.name)) stops.push(match.name);
  }
  return stops;
}

/** Uğrak iptalinde hat ifadesini ("Rumeli Kavağı-Eminönü") ayırır. */
function extractRoutePrefix(text: string, stopPhraseIndex: number): string | undefined {
  let raw = text.slice(0, stopPhraseIndex).trim();
  if (!raw) return undefined;
  const suffix =
    /\s+(?:hatt[ıi]n[ıi]n?|hatt[ıi]|seferlerimizin|seferlerinin|seferimizin|seferinin|seferleri|seferi|ring)$/iu;
  // "Hattı seferlerinin" gibi zincirler tek geçişte temizlenmez.
  while (suffix.test(raw)) raw = raw.replace(suffix, "").trim();
  return raw.length >= 3 ? raw : undefined;
}

/**
 * Tek bir iptal maddesini sınıflandırır. Sıra önemlidir: en somut ifade
 * (uğrak → güzergâh değişikliği → saat aralığı → saatli sefer → hat) önce gelir.
 */
export function classifyCancellationItem(text: string): CancellationEffect {
  const clean = text.replace(/\s+/g, " ").trim();
  const times = extractHhmmList(clean);

  if (ROUTE_CHANGE_RE.test(clean)) {
    return {
      kind: "ROUTE_CHANGE",
      text: clean,
      skippedStops: [],
      times,
      confidence: "CONFIRMED",
    };
  }

  if (STOP_SKIP_RE.test(clean)) {
    const stopMatches = findStopMatches(clean);
    const skippedStops = extractAffectedStops(clean);
    const stopIdx = stopMatches[0]?.index ?? clean.search(/uğra|ugra/i);
    return {
      kind: "STOP_SKIP",
      text: clean,
      routeText: stopIdx > 0 ? extractRoutePrefix(clean, stopIdx) : undefined,
      skippedStops,
      times,
      // Uğrak adı okunamadıysa yine uğrak iptalidir; ama hangi iskele olduğu
      // belirsizdir → UNCERTAIN (yolcuya "şu uğrak iptal" denmez).
      confidence: skippedStops.length > 0 ? "CONFIRMED" : "UNCERTAIN",
    };
  }

  if (times.length >= 2 && TIME_RANGE_RE.test(clean)) {
    return {
      kind: "TIME_RANGE",
      text: clean,
      skippedStops: [],
      times,
      confidence: "CONFIRMED",
    };
  }

  if (times.length > 0) {
    return {
      kind: "FULL_TRIP",
      text: clean,
      skippedStops: [],
      times,
      confidence: "CONFIRMED",
    };
  }

  // Rota/hat ifadesi var mı? ("… Hattı seferleri", "Boğaz Turu")
  const routeAnchor =
    /hatt[ıi]|seferler|seferi|turu|turları|turlari|ring|ada(sı)?\b|köy|koy/i.test(clean) ||
    isKnownPier(clean.replace(/\s+(hatt[ıi]|seferleri|seferi|turu).*$/i, "").trim());

  return {
    kind: "ROUTE",
    text: clean,
    skippedStops: [],
    times,
    confidence: routeAnchor ? "CONFIRMED" : "UNCERTAIN",
  };
}

/**
 * Bir duyurudaki tüm iptal maddelerini sınıflandırır (tekrarsız, kaynak sırası).
 * `extractCancellationItems` kullanılır: madde listesi üretilmez, kaynaktan
 * çıkarılır (boilerplate ayıklanır).
 */
export function analyzeAnnouncementCancellations(
  announcement: Pick<OperatorAnnouncement, "title" | "body">
): CancellationEffect[] {
  return extractCancellationItems(announcement).map(classifyCancellationItem);
}

/** İptal duyurusu mu? (tip + doğrulama + güncellik + gerçek iptal ifadesi) */
export function isCancellationAnnouncement(a: OperatorAnnouncement): boolean {
  if (!a.sourceVerified) return false;
  if (a.type !== "CANCELLATION" && a.type !== "CANCELLED_TRIPS") return false;
  if (!isAnnouncementCurrent(a)) return false;
  const text = `${a.title || ""} ${a.body || ""}`.toLocaleLowerCase("tr");
  if (text.includes("bulunmamaktadır") || text.includes("bulunmamaktadir")) return false;
  return (
    text.includes("iptal") ||
    text.includes("yapılamamakta") ||
    text.includes("yapilamamakta")
  );
}

/** Güncel + doğrulanmış iptal duyuruları (id tekrarı ayıklanır). */
export function selectActiveCancellationAnnouncements(
  announcements: readonly OperatorAnnouncement[]
): OperatorAnnouncement[] {
  const seen = new Set<string>();
  const out: OperatorAnnouncement[] = [];
  for (const a of announcements) {
    if (!isCancellationAnnouncement(a)) continue;
    const key = a.operator+"|"+a.id;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(a);
  }
  return out;
}

/** Duyurunun kaynak tazeliği şüpheli mi? (fallback/arşivden geldiyse) */
export interface UnverifiedSourceLike {
  operator: string;
  url?: string;
  reason: string;
  checkedAt?: string;
}

/** Bir firmanın satırında gösterilecek iptal edilmiş sefer (tarifeden). */
export interface CancelledTripItem {
  tripId: string;
  operator: string;
  departureTime: string;
  origin: string;
  destination: string;
}

export interface OperatorCancellationRow {
  checkedAt?: string;
  operator: string;
  slug: string;
  /** Satırda kayan maddeler (kısa, tekrarsız, kaynak sırası korunur). */
  items: string[];
  effects: CancellationEffect[];
  cancelledTrips: CancelledTripItem[];
  announcements: OperatorAnnouncement[];
  /**
   * HAS_CANCELLATIONS: gösterilecek iptal var.
   * UNVERIFIED_ONLY: iptal yok AMA kaynak doğrulanamadı → "iptal yok" denmez.
   */
  status: "HAS_CANCELLATIONS" | "UNVERIFIED_ONLY";
  source?: UnverifiedSourceLike;
}

/** Metin tekrarını yakalamak için sadeleştirme (yalnızca karşılaştırma). */
function itemKey(text: string): string {
  return text
    .toLocaleLowerCase("tr")
    .replace(/[^a-z0-9çğıöşü]+/g, " ")
    .trim();
}

/** Uğrak iptali için kısa etiket: "Emirgan uğraması iptal (Rumeli Kavağı-Eminönü)" */
function stopSkipLabel(effect: CancellationEffect): string {
  if (effect.skippedStops.length === 0) return effect.text;
  const base = `${effect.skippedStops.join(", ")} uğraması iptal`;
  // Aynı iskele birden çok hatta iptal edilebilir; hat yazılmazsa iki ayrı
  // duyuru tek maddede birleşir ve yolcu hangi hattın etkilendiğini göremez.
  return effect.routeText ? `${base} (${effect.routeText})` : base;
}

/**
 * Firma başına TEK satır modeli üretir.
 *
 * Sıra: tarifede karşılığı olan kesin iptal seferler → uğrak iptalleri →
 * hat/saat maddeleri. Aynı metin bir kez gösterilir.
 */
export function buildOperatorCancellationRows(input: {
  announcements: readonly OperatorAnnouncement[];
  cancelledTrips: readonly CancelledTripItem[];
  unverified?: readonly UnverifiedSourceLike[];
}): OperatorCancellationRow[] {
  const active = selectActiveCancellationAnnouncements(input.announcements);
  const rows = new Map<string, OperatorCancellationRow>();

  const ensure = (operator: string): OperatorCancellationRow => {
    const existing = rows.get(operator);
    if (existing) return existing;
    const created: OperatorCancellationRow = {
      operator,
      slug: operatorSlug(operator),
      items: [],
      effects: [],
      cancelledTrips: [],
      announcements: [],
      status: "HAS_CANCELLATIONS",
    };
    rows.set(operator, created);
    return created;
  };

  // 1) Tarifede karşılığı olan kesin iptal edilmiş seferler (en somut bilgi).
  const tripsByOperator = new Map<string, CancelledTripItem[]>();
  for (const trip of input.cancelledTrips) {
    const list = tripsByOperator.get(trip.operator ?? "") ?? [];
    list.push(trip);
    tripsByOperator.set(trip.operator ?? "", list);
  }
  for (const [operator, trips] of tripsByOperator) {
    if (!operator) continue;
    const row = ensure(operator);
    row.cancelledTrips = [...trips].sort((a, b) =>
      a.departureTime.localeCompare(b.departureTime)
    );
  }

  // 2) Duyuru maddeleri
  for (const announcement of active) {
    const row = ensure(announcement.operator);
    if (announcement.checkedAt && (!row.checkedAt || announcement.checkedAt > row.checkedAt)) row.checkedAt = announcement.checkedAt;
    if (!row.announcements.some((a) => a.id === announcement.id)) {
      row.announcements.push(announcement);
    }
    for (const effect of analyzeAnnouncementCancellations(announcement)) {
      // Belirsiz madde de saklanır (detay sayfası "incelenecek" olarak ayırır)
      // ama satır metnine KESİN iptal gibi yazılmaz.
      if (row.effects.some((e) => itemKey(e.text) === itemKey(effect.text))) continue;
      row.effects.push(effect);
    }
  }

  // 3) Satır metinleri: seferler → uğrak → hat
  for (const row of rows.values()) {
    const seen = new Set<string>();
    const items: string[] = [];
    const push = (label: string) => {
      const key = itemKey(label);
      if (!key || seen.has(key)) return;
      seen.add(key);
      items.push(label);
    };

    for (const trip of row.cancelledTrips) {
      push(
        `${trip.departureTime} ${trip.origin} → ${trip.destination} İPTAL`
      );
    }
    for (const effect of row.effects) {
      if (effect.confidence !== "CONFIRMED") continue;
      if (effect.kind === "STOP_SKIP") push(stopSkipLabel(effect));
    }
    for (const effect of row.effects) {
      if (effect.confidence !== "CONFIRMED") continue;
      if (effect.kind !== "STOP_SKIP") push(effect.text);
    }
    row.items = items;
    if (items.length === 0) row.status = "UNVERIFIED_ONLY";
  }

  // 4) Yalnızca kaynağı doğrulanamayan firmalar (iptal bilgisi eksik olabilir)
  for (const source of input.unverified ?? []) {
    if (rows.has(source.operator)) { rows.get(source.operator)!.source = source; continue; }
    rows.set(source.operator, {
      operator: source.operator,
      slug: operatorSlug(source.operator),
      items: [],
      effects: [],
      cancelledTrips: [],
      announcements: [],
      status: "UNVERIFIED_ONLY",
      source,
    });
  }

  return [...rows.values()].sort((a, b) => {
    if (a.status !== b.status) return a.status === "HAS_CANCELLATIONS" ? -1 : 1;
    if (b.items.length !== a.items.length) return b.items.length - a.items.length;
    return a.operator.localeCompare(b.operator, "tr");
  });
}

/** Duyurunun iptal nedeni (varsa) — detay sayfası başlığı için. */
export function cancellationReasonOf(
  announcements: readonly OperatorAnnouncement[]
): string | undefined {
  for (const a of announcements) {
    const reason = extractCancellationReason(a);
    if (reason) return reason;
  }
  return undefined;
}

export interface AlternativeTrip {
  tripId: string;
  departureTime: string;
  origin: string;
  destination: string;
  /** İptal edilen seferden kaç dakika sonra kalkıyor. */
  waitMinutes: number;
}

function hhmmToMinutes(value: string): number {
  const [h, m] = value.split(":");
  return Number(h) * 60 + Number(m);
}

/**
 * İptal edilen sefere ALTERNATİF sefer önerir.
 *
 * Kurallar (deterministik):
 *  - aynı firma, aynı kalkış ve varış iskelesi,
 *  - iptal edilenden SONRA kalkan,
 *  - en fazla `maxWaitMinutes` sonra,
 *  - iptal edilmiş bir sefer alternatif olarak ÖNERİLMEZ.
 *
 * Uydurma yok: yalnızca tarifedeki gerçek kayıtlar döner; sefer yoksa boş dizi.
 */
export function findAlternativeTrips(input: {
  cancelled: {
    tripId: string;
    operator: string;
    departureTime: string;
    origin: string;
    destination: string;
  }[];
  schedules: readonly {
    id: string;
    operator: string;
    origin: string;
    destination: string;
    departureTime: string;
  }[];
  maxWaitMinutes?: number;
  limitPerTrip?: number;
}): AlternativeTrip[] {
  const maxWait = input.maxWaitMinutes ?? 180;
  const limit = input.limitPerTrip ?? 2;
  const cancelledIds = new Set(input.cancelled.map((c) => c.tripId));
  const out: AlternativeTrip[] = [];

  for (const gone of input.cancelled) {
    const fromMin = hhmmToMinutes(gone.departureTime);
    const candidates = input.schedules
      .filter(
        (s) =>
          !cancelledIds.has(s.id) &&
          s.operator === gone.operator &&
          s.origin === gone.origin &&
          s.destination === gone.destination &&
          hhmmToMinutes(s.departureTime) > fromMin &&
          hhmmToMinutes(s.departureTime) - fromMin <= maxWait
      )
      .sort((a, b) => a.departureTime.localeCompare(b.departureTime))
      .slice(0, limit);

    for (const s of candidates) {
      out.push({
        tripId: s.id,
        departureTime: s.departureTime,
        origin: s.origin,
        destination: s.destination,
        waitMinutes: hhmmToMinutes(s.departureTime) - fromMin,
      });
    }
  }

  return out;
}

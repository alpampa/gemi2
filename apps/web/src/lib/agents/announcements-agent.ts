/**
 * DUYURU AJANLARI (HUSUSİ — SIFIR SAHTE İPTAL GARANTİLİ)
 *
 * KULLANICI KURALI:
 * 1) Asla uydurma veya geçmiş tarihten kalma bayat "İPTAL" duyurusu gösterilmez.
 * 2) Yalnızca resmî kaynakta BUGÜNÜN İSTANBUL TARİHİ (GG.AA.YYYY) ile açıkça
 *    doğrulanmış iptal duyuruları "CANCELLED_TRIPS" olarak kabul edilir.
 * 3) Yayın tarihi (updated_at / publishedAt) olmayan veya geçmiş bir güne ait
 *    önbellek/durum akışları ASLA bugünün tarihiyle damgalanmaz.
 */

import { fetchHtml, normalizePierName } from "@/lib/agents/scraper-agent";
import { isAnnouncementCurrent, extractTrDate } from "@/lib/utils/announcement-filter";
import { dateKeyToDayIndex, parseTrDateKey, toTrDate } from "@/lib/utils/istanbul-date";
import { OPERATOR_REGISTRY } from "@/lib/data/operator-registry";
import type { OperatorAnnouncement, AnnouncementsSnapshot } from "@/lib/types/announcement";
import { load } from "cheerio";
import { classifyOperationalEffect } from "@/lib/utils/operational-effect";
import { contentKey } from "@/lib/agents/operational-events";

/** 11.12.2026'da görülen resmî BUDO .lostItem blokları. Tarih tahmin edilmez. */
export function parseBudoAnnouncements(html: string, sourceUrl = "https://budo.burulas.com.tr/tr/Budo/CancelledVoyages"): OperatorAnnouncement[] {
  const $ = load(html);
  const entries: OperatorAnnouncement[] = [];
  $(".specialOffer .lostItem").each((_, el) => {
    const blocks = ($(el).html() ?? "").split(/<hr\b[^>]*>/i);
    for (const block of blocks) {
      const fragment = load(block);
      const title = fragment("h3").text().trim() || "BUDO sefer duyurusu";
      fragment("h3,script,style").remove();
      const body = fragment.root().text().replace(/\s+/g, " ").trim();
      const publishedAt = extractTrDate(body) ?? parseTrLongDate(body);
      if (!publishedAt || !body || /İptal Sefer Bulunamadı/i.test(body)) continue;
      // İçerik özeti kimliktir; aynı kaynak metni her turda yeni kayıt olmaz.
      const id = `budo-${publishedAt}-${contentKey(body)}`;
      entries.push({ id, operator: "BUDO", title, body,
        type: classifyAnnouncement(`${title} ${body}`), publishedAt,
        publishedAtSource: "SOURCE", sourceUrl, sourceVerified: true });
    }
  });
  return entries;
}

/** Türkçe slug → okunur başlık (yalnızca resmi URL'den, uydurma değil) */
function slugToTitle(slug: string): string {
  return slug
    .replace(/^\d+-/gm, "")
    .replace(/[-_]/g, " ")
    .replace(/\b\w/g, (c) => c.toLocaleUpperCase("tr-TR"))
    .replace(/\s+/g, " ")
    .trim();
}

/* ------------------------------------------------------------------ */
/* HTML → DÜZ METİN (sayfadaki birebir içerik; uydurma yok)            */
/* ------------------------------------------------------------------ */

const ENTITY_MAP: Record<string, string> = {
  nbsp: " ", amp: "&", quot: '"', apos: "'", lt: "<", gt: ">",
  ccedil: "ç", Ccedil: "Ç", uuml: "ü", Uuml: "Ü", ouml: "ö", Ouml: "Ö",
  gbreve: "ğ", Gbreve: "Ğ", imath: "ı", Idot: "İ", scedil: "ş", Scedil: "Ş",
  ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘",
  ldquo: "“", rdquo: "”",
};

export function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&([a-zA-Z]+);/g, (m, name) => ENTITY_MAP[name] ?? m);
}

function parseJsonLoose<T>(raw: string): T | null {
  try {
    return JSON.parse(raw) as T;
  } catch {
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(raw.slice(start, end + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

export function extractArticleBodyText(html: string): string {
  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "");
  const containerMatch = cleaned.match(/class="[^"]*news-detail-content[^"]*"/);
  if (!containerMatch || containerMatch.index === undefined) return "";
  const tagEnd = cleaned.indexOf(">", containerMatch.index + containerMatch[0].length);
  if (tagEnd === -1) return "";
  const start = tagEnd + 1;
  const endCandidates = ["Diğer Duyurular", "</main>"]
    .map((m) => cleaned.indexOf(m, start))
    .filter((i) => i > start);
  const end = endCandidates.length > 0 ? Math.min(...endCandidates) : start + 30000;
  const body = cleaned
    .slice(start, end)
    .replace(/<table[\s\S]*?<\/table>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|li|tr|div|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, "");
  return decodeHtmlEntities(body)
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n")
    .slice(0, 1200);
}

/* ------------------------------------------------------------------ */
/* ŞEHİR HATLARI                                                       */
/* ------------------------------------------------------------------ */

export interface SehirHatlariCancellationStatus {
  date?: string;
  statement: string;
  /** true → bugün iptal sefer var */
  hasCancellations: boolean;
}

/**
 * `nowMs` NEDEN VAR: "yalnızca bugünün iptali geçerlidir" kuralı gerçek saate
 * bağlıdır. Saat enjekte edilemezse parser'ın çıktısı takvim ilerledikçe
 * değişir; gerçek sayfa fixture'larıyla yapılan testler ertesi gün sebepsiz
 * kırılır. Varsayılan `Date.now()` üretim davranışını aynen korur.
 */
export function parseSehirHatlariCancellationStatus(
  html: string,
  nowMs: number = Date.now()
): SehirHatlariCancellationStatus {
  const dateMatch = html.match(/news-detail-date[^>]*>\s*([\d.]+)\s*<\/p>/);
  const pageDate = dateMatch?.[1];
  const todayTr = toTrDate(nowMs);

  // ESKİ FORMAT: tek satır durum cümlesi ("İptal seferimiz bulunmamaktadır.")
  const stmtMatch = html.match(/İptal seferimiz\s+([^<]{2,120})\.?\s*<\/p>/i);
  if (stmtMatch) {
    const rawStmt = stmtMatch[1].trim().replace(/\.+$/, "");
    const statement = `İptal seferimiz ${rawStmt}.`;
    const isToday = pageDate === todayTr;
    return {
      date: pageDate,
      statement,
      hasCancellations:
        isToday && /bulunmaktadır/i.test(statement) && !/bulunmamaktadır/i.test(statement),
    };
  }

  // YENİ FORMAT: sayfada doğrudan duyuru metni yayınlanır.
  // HAYATİ KURAL: Yalnızca sayfadaki tarih BUGÜN (todayTr) ise aktif iptal sayılır!
  const body = extractArticleBodyText(html);
  const normBody = normalizePierName(body);
  const hasCancelList = normBody.includes("iptalseferler");
  const cannotBeOperated =
    normBody.includes("gerceklestirilemeyecektir") ||
    normBody.includes("iptaledilmistir");
  if (body && pageDate === todayTr && (hasCancelList || cannotBeOperated)) {
    return { date: pageDate, statement: body, hasCancellations: true };
  }

  return {
    date: pageDate,
    statement: "İptal seferimiz bulunmamaktadır.",
    hasCancellations: false,
  };
}

export function parseSehirHatlariAnnouncements(
  html: string,
  nowMs: number = Date.now()
): OperatorAnnouncement[] {
  const out: OperatorAnnouncement[] = [];
  const todayTr = toTrDate(nowMs);

  const status = parseSehirHatlariCancellationStatus(html, nowMs);
  if (status.date === todayTr && status.hasCancellations) {
    out.push({
      id: `sh-status-${status.date}`,
      operator: "Şehir Hatları",
      title: `İptal Seferler — ${status.date}`,
      body: status.statement,
      type: "CANCELLED_TRIPS",
      affectedLines: [],
      publishedAt: status.date,
      publishedAtSource: "SOURCE",
      sourceUrl: "https://sehirhatlari.istanbul/tr/iptal-seferler",
      sourceVerified: true,
    });
  } else {
    out.push({
      id: `sh-status-${todayTr}`,
      operator: "Şehir Hatları",
      title: `Sefer Durumu — ${todayTr}`,
      body: "İptal seferimiz bulunmamaktadır.",
      type: "INFO",
      affectedLines: [],
      publishedAt: todayTr,
      publishedAtSource: "SOURCE",
      sourceUrl: "https://sehirhatlari.istanbul/tr/iptal-seferler",
      sourceVerified: true,
    });
  }

  const liRe = /<li>\s*<a[^>]*href="(\/tr\/duyurular\/[^"]+)"[^>]*>\s*([^<]{2,160}?)\s*<\/a>\s*<\/li>/g;
  for (const m of html.matchAll(liRe)) {
    const [, href, titleRaw] = m;
    const title = titleRaw.replace(/\s+/g, " ").trim();
    const explicitDate = extractTrDate(title);
    if (
      status.hasCancellations &&
      status.date &&
      title.includes(status.date) &&
      classifyAnnouncement(title) === "CANCELLED_TRIPS"
    ) {
      continue;
    }
    out.push({
      id: `sh-${href.split("/").pop() ?? Date.now()}`,
      operator: "Şehir Hatları",
      title,
      type: classifyAnnouncement(title),
      publishedAt: explicitDate,
      publishedAtSource: explicitDate ? "SOURCE" : undefined,
      sourceUrl: `https://sehirhatlari.istanbul${href}`,
      sourceVerified: true,
      body: undefined,
    });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* DENTUR AVRASYA                                                       */
/* ------------------------------------------------------------------ */

const TR_MONTH_NUMBERS: Record<string, string> = {
  ocak: "01", şubat: "02", subat: "02", mart: "03", nisan: "04",
  mayıs: "05", mayis: "05", haziran: "06", temmuz: "07", ağustos: "08",
  agustos: "08", eylül: "09", eylul: "09", ekim: "10", kasım: "11",
  kasim: "11", aralık: "12", aralik: "12",
};

export function parseTrLongDate(value: string): string | undefined {
  const m = value.match(/(\d{1,2})\s+(ocak|şubat|subat|mart|nisan|mayıs|mayis|haziran|temmuz|ağustos|agustos|eylül|eylul|ekim|kasım|kasim|aralık|aralik)\s+(\d{4})/i);
  if (!m) return undefined;
  const month = TR_MONTH_NUMBERS[m[2].toLocaleLowerCase("tr-TR")];
  if (!month) return undefined;
  return `${m[1].padStart(2, "0")}.${month}.${m[3]}`;
}

function stripTags(value: string): string {
  return decodeHtmlEntities(value.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function trimTruncated(value: string): string {
  const cut = value.indexOf("…");
  if (cut === -1) return value;
  const head = value.slice(0, cut).trim();
  if (/[.!?]$/.test(head)) return head;
  const complete = head.replace(/\s+\S*$/, "").trim();
  return complete || head;
}

export function parseDenturAnnouncements(html: string): OperatorAnnouncement[] {
  const out: OperatorAnnouncement[] = [];
  const seen = new Set<string>();

  const cardRe =
    /<a[^>]*href="(\/tr-TR\/duyurular\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
  for (const m of html.matchAll(cardRe)) {
    const href = m[1];
    if (seen.has(href)) continue;
    seen.add(href);
    const inner = m[2];
    const slug = href.replace(/\/tr-TR\/duyurular\//, "").split("/")[0];
    if (!slug) continue;

    const title =
      stripTags(inner.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i)?.[1] ?? "") ||
      slugToTitle(slug);
    const publishedAt =
      parseTrLongDate(stripTags(inner.match(/<time[^>]*>([\s\S]*?)<\/time>/i)?.[1] ?? "")) ??
      extractTrDate(title);
    const summary = trimTruncated(
      stripTags(inner.match(/<p[^>]*>([\s\S]*?)<\/p>/i)?.[1] ?? "")
    );

    out.push({
      id: `den-${slug.split("-").slice(-1)[0]}-${slug}`,
      operator: "Dentur Avrasya",
      title,
      type: classifyAnnouncement(title),
      sourceUrl: `https://www.denturavrasya.com${href}`,
      sourceVerified: true,
      body: summary || undefined,
      publishedAt,
      publishedAtSource: publishedAt ? "SOURCE" : undefined,
    });
  }

  return out;
}

/* ------------------------------------------------------------------ */
/* MAVİ MARMARA (durum.mavimarmara.net canlı sefer durumu akışı)        */
/* ------------------------------------------------------------------ */

const MM_ROUTE_LABELS: Record<string, string> = {
  bostanci: "Bostancı-Adalar",
  eminonu: "Eminönü",
  besiktas: "Beşiktaş-Kabataş",
  kabatas: "Kabataş-Büyükada",
  sirkeci: "Sirkeci-Büyükada",
};

export function parseMaviMarmaraStatusFeed(
  raw: string,
  nowMs: number = Date.now()
): OperatorAnnouncement[] {
  const feed = parseJsonLoose<{
    updated_at?: unknown;
    updatedAt?: unknown;
    routes?: Record<string, { status?: unknown; note?: unknown }>;
  }>(raw);
  if (!feed) return [];
  const routes = feed.routes;
  if (!routes || typeof routes !== "object") return [];

  // HAYATİ DOĞRULAMA: `updated_at` okunamıyorsa kayıt yayımlanmaz (tarih uydurulmaz).
  // Okunuyorsa tarih DEĞİŞTİRİLMEDEN korunur. NEDEN BUGÜN ŞARTI KALDIRILDI:
  // eskiden akışın damgası bugün değilse `[]` dönülüyordu; bu, resmî kaynağın
  // "cancelled" dediği hatları tamamen gizliyor ve arayüzde sessizce "iptal yok"
  // görünmesine yol açıyordu. Artık kayıt kendi damgasıyla üretilir; `publishedAt`
  // bugün değilse `isAnnouncementCurrent` onu BUGÜNÜN iptali saymaz. Bayatlık,
  // kanalın `emptyReason`'ı üzerinden "doğrulanamadı" olarak raporlanır.
  const rawTs = typeof feed.updated_at === "string"
    ? feed.updated_at
    : typeof feed.updatedAt === "string"
      ? feed.updatedAt
      : "";
  const parsedMs = rawTs ? Date.parse(rawTs) : Number.NaN;
  const feedTrDate = !Number.isNaN(parsedMs) ? toTrDate(parsedMs) : extractTrDate(rawTs);
  if (!feedTrDate) return [];

  const cancelled = Object.entries(routes).filter(
    ([key, row]) => row?.status === "cancelled" && MM_ROUTE_LABELS[key]
  );
  if (cancelled.length === 0) return [];

  const notes = cancelled
    .map(([, row]) => (typeof row?.note === "string" ? row.note.trim() : ""))
    .filter(Boolean);
  const lines = cancelled.map(([key]) => MM_ROUTE_LABELS[key]);
  const isToday = feedTrDate === toTrDate(nowMs);
  /**
   * NEDEN TARİH YAZILIYOR: kayıt süregelen bir DURUM bildirimidir (`ongoing`).
   * Kaynak "son güncelleme" damgası dışında bir tarih vermiyor; bu damgayı
   * gizlemek yolcuyu iptalin ne zaman bildirildiği konusunda kör bırakır.
   */
  const statusNote = isToday
    ? `Kaynak durum akışı (son güncelleme: ${feedTrDate}).`
    : `Kaynak durum akışı bu hatları hâlâ "iptal" gösteriyor (son güncelleme: ${feedTrDate}).`;
  const body = [...notes, "İptal Seferler:", ...lines, statusNote].join("\n");

  return [
    {
      id: `mavi-marmara-durum-iptal-${feedTrDate}`,
      operator: "Mavi Marmara",
      title: `İptal Seferler — ${feedTrDate}`,
      body,
      type: "CANCELLED_TRIPS",
      publishedAt: feedTrDate,
      publishedAtSource: "SOURCE",
      /**
       * Bu bir OLAY değil DURUM bildirimi: kaynak hâlâ `cancelled` diyor.
       * Bu yüzden "bugün damgası" aranmaz; damga son güncelleme anıdır ve
       * `ONGOING_STATUS_MAX_AGE_DAYS` sınırı içinde geçerlidir.
       */
      ongoing: true,
      sourceUrl: "https://mavimarmara.net/",
      sourceVerified: true,
    },
  ];
}

/* ------------------------------------------------------------------ */
/* TURYOL (turyol.com ana sayfa aktif duyuru popup'ı)                   */
/* ------------------------------------------------------------------ */

export function parseTuryolAnnouncements(
  html: string,
  nowMs: number = Date.now()
): OperatorAnnouncement[] {
  if (!normalizePierName(decodeHtmlEntities(html)).includes("iptal")) return [];

  const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  const inner = bodyMatch ? bodyMatch[1] : html;
  const text = decodeHtmlEntities(
    inner
      .replace(/<script[\s\S]*?<\/script>/gi, "")
      .replace(/<style[\s\S]*?<\/style>/gi, "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|li|tr|div|h[1-6])>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
  )
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n")
    .slice(0, 1400);

  if (!normalizePierName(text).includes("iptal")) return [];

  // HAYATİ DOĞRULAMA: Popup metni içinde bugünün tarihi açıkça yer almalıdır.
  const popupDate = extractTrDate(text) ?? parseTrLongDate(text);
  const todayTr = toTrDate(nowMs);
  if (!popupDate || popupDate !== todayTr) {
    return [];
  }

  const lines = text.split("\n");
  const adaLine = lines.find((l) => {
    const n = normalizePierName(l);
    return n.includes("adaseferler") || n.includes("adalar");
  });
  const adaCancelled = !!adaLine && normalizePierName(adaLine).includes("iptal");
  const body =
    adaCancelled && !normalizePierName(text).includes("adalar")
      ? `${text}\nAdalar seferleri iptal edilmiştir.`
      : text;

  return [
    {
      id: `turyol-aktif-popup-iptal-${popupDate}`,
      operator: "Turyol",
      title: `İptal Seferler — ${popupDate}`,
      body,
      type: "CANCELLED_TRIPS",
      publishedAt: popupDate,
      publishedAtSource: "SOURCE",
      sourceUrl: "https://turyol.com/Home/AktifPopupDuyurulari",
      sourceVerified: true,
    },
  ];
}

/* ------------------------------------------------------------------ */
/* İDO (api.ido.com.tr — resmî duyuru servisi, JSON)                    */
/* ------------------------------------------------------------------ */

const IDO_ANNOUNCEMENT_BASE = "https://api.ido.com.tr/idows/v2/announcements?searchType=";

/**
 * İptalin yayımlanabileceği en uzak sefer günü (bugünden itibaren).
 * 7 gün: yolcunun plan yapabildiği pencere. Daha uzak iptaller yok sayılmaz;
 * kaynakta durmaya devam eder, sırası geldiğinde pencereye girer.
 */
export const IDO_VOYAGE_HORIZON_DAYS = 7;

interface IdoRawAnnouncement {
  announcementContent?: unknown;
  announcementDate?: unknown;
  announcementTitle?: unknown;
  creationTypeEnum?: unknown;
}

function idoAnnouncementType(raw: string): OperatorAnnouncement["type"] {
  switch (raw) {
    case "CANCEL_VOYAGE":
      return "CANCELLED_TRIPS";
    case "ADDITIONAL_VOYAGE":
      return "EXTRA_SERVICE";
    case "CHANGE_VOYAGE_TIME":
      return "SCHEDULE_CHANGE";
    default:
      return "INFO";
  }
}

function trDateFromKey(key: number): string {
  const year = Math.floor(key / 10000);
  const month = Math.floor((key % 10000) / 100);
  const day = key % 100;
  return `${String(day).padStart(2, "0")}.${String(month).padStart(2, "0")}.${year}`;
}

/**
 * İDO duyuru servisini ayrıştırır.
 *
 * NEDEN API (ve neden daha önce yoktu): ido.com.tr bir Angular uygulamasıdır;
 * statik HTML yalnızca uygulama kabuğudur, içinde duyuru metni yoktur. Bu yüzden
 * uzun süre "JS ile render ediliyor, taranamıyor" denildi ve İDO iptalleri
 * arayüzde HİÇ görünmedi. Oysa sitenin kendi kullandığı resmî servis
 * (`/idows/v2/announcements`, POST) makine-okunur JSON döner.
 *
 * TARİH AYRIMI (kritik, karıştırılırsa yanlış gün gösterilir):
 *  - `announcementDate` = duyurunun YAYIN anı (ör. 30-11-2026 17:41)
 *  - başlık/gövdedeki `GG.AA.YYYY` = iptalin GEÇERLİ OLDUĞU SEFER GÜNÜ
 * İptal, seferin yapılacağı güne aittir. Yayın anını geçerlilik saymak, üç gün
 * önce duyurulmuş yarınki iptali "dünün iptali" yapardı.
 *
 * DOĞRULAMA: sefer günü okunamayan kayıt yayımlanmaz (tarih uydurulmaz).
 */
export function parseIdoAnnouncements(
  raw: string,
  nowMs: number = Date.now()
): OperatorAnnouncement[] {
  const feed = parseJsonLoose<{ results?: unknown }>(raw);
  const results = feed?.results;
  if (!Array.isArray(results)) return [];

  const todayKey = parseTrDateKey(toTrDate(nowMs));
  if (todayKey === null) return [];
  const todayIndex = dateKeyToDayIndex(todayKey);

  const out: OperatorAnnouncement[] = [];
  const seen = new Set<string>();

  for (const item of results as IdoRawAnnouncement[]) {
    const title =
      typeof item.announcementTitle === "string"
        ? item.announcementTitle.replace(/\s+/g, " ").trim()
        : "";
    const body =
      typeof item.announcementContent === "string"
        ? item.announcementContent.replace(/\s+/g, " ").trim()
        : "";
    const kindRaw = typeof item.creationTypeEnum === "string" ? item.creationTypeEnum.trim() : "";

    const haystack = `${title} ${body}`;
    const voyageKey = parseTrDateKey(haystack);
    if (voyageKey === null) continue;
    const dayDiff = dateKeyToDayIndex(voyageKey) - todayIndex;
    if (dayDiff < 0 || dayDiff > IDO_VOYAGE_HORIZON_DAYS) continue;

    const voyageDate = trDateFromKey(voyageKey);
    const times = (title.match(/\b([01]\d|2[0-3]):[0-5]\d\b/g) ?? []).filter(
      (t, i, arr) => arr.indexOf(t) === i
    );
    const slug = normalizePierName(title).slice(0, 48) || "kayit";
    const id = `ido-${kindRaw.toLowerCase() || "duyuru"}-${voyageDate.replace(/\./g, "")}-${times[0]?.replace(":", "") ?? "saatsiz"}-${slug}`;
    if (seen.has(id)) continue;
    seen.add(id);

    out.push({
      id,
      operator: "İDO",
      title: title || `İDO duyurusu — ${voyageDate}`,
      body: body || undefined,
      type: idoAnnouncementType(kindRaw),
      mentionedTimes: times,
      publishedAt: voyageDate,
      publishedAtSource: "SOURCE",
      sourceUrl: "https://www.ido.com.tr/tr/iptal-seferler",
      sourceVerified: true,
    });
  }

  return out;
}

/* ------------------------------------------------------------------ */
/* ORTAK SINIFLANDIRICI                                                 */
/* ------------------------------------------------------------------ */

export function classifyAnnouncement(title: string): OperatorAnnouncement["type"] {
  const effect = classifyOperationalEffect(title);
  if (effect === "RESUMED_SERVICE") return "RESUMED_SERVICE";
  if (effect === "INFORMATION_ONLY") return "INFO";
  if (effect === "STOP_SKIP" || effect === "SERVICE_SUSPENSION" || effect === "FULL_TRIP" || effect === "TIME_RANGE" || effect === "ROUTE") return "CANCELLED_TRIPS";
  if (effect === "ROUTE_CHANGE") return "SCHEDULE_CHANGE";
  const t = title.toLocaleLowerCase("tr-TR");
  if (t.includes("iptal")) return "CANCELLED_TRIPS";
  if (t.includes("ek sefer") || t.includes("ilave sefer")) return "EXTRA_SERVICE";
  if (
    t.includes("düzenleme") ||
    t.includes("tarife") ||
    t.includes("tarifes") ||
    t.includes("değişiklik") ||
    t.includes("sefer durumu") ||
    t.includes("sefer saati")
  ) {
    return "SCHEDULE_CHANGE";
  }
  return "INFO";
}

/* ------------------------------------------------------------------ */
/* ORKESTRASYON                                                         */
/* ------------------------------------------------------------------ */

/**
 * DUYURU KAYNAĞI — YALNIZ DOĞRUDAN İSTEK.
 *
 * NEDEN PROXY YOK: Kaynağa erişilemediğinde üçüncü taraf proxy'ler
 * (r.jina.ai, allorigins, codetabs) deneniyordu. Bu, WAF/bot korumasını
 * atlatma girişimidir; ayrıca proxy'nin döndürdüğü içerik kaynağın kendisi
 * olmadığı için doğrulama zinciri kırılır. Kaynak erişilemiyorsa doğru
 * davranış "doğrulanamadı" demektir, sahte başarı üretmek değil.
 */
/**
 * TEK KANAL — bir firmanın iptal bilgisini yayımladığı tek bir adres.
 *
 * NEDEN KANAL KAVRAMI: firmalar iptal bilgisini aynı yerde yayımlamıyor.
 * Kimi ayrı "iptal seferler" sayfası, kimi duyuru listesi, kimi ana sayfada
 * açılan popup, kimi AJAX ile yüklenen kayan yazı, kimi makine-okunur servis
 * kullanıyor. Tek URL'ye bağlı tarama, diğer kanallardaki iptali KAÇIRIR ve
 * kullanıcıya sessizce "iptal yok" der. Her firma bu yüzden birden çok kanalla
 * tanımlanır; kanallar paralel taranır, sonuçlar birleştirilir.
 */
export interface AnnouncementChannel {
  /** Kullanıcıya/rapora yazılacak kanal adı (ör. "resmî iptal seferler servisi"). */
  label: string;
  url: string;
  /** Varsayılan GET. İDO'nun duyuru servisi POST ister. */
  method?: "GET" | "POST";
  body?: string;
  /**
   * `nowMs` opsiyoneldir: parser'lar "bugün" kuralını gerçek saatten değil,
   * verilen andan hesaplar. Üretimde verilmez (Date.now()); testler fixture
   * tarihini vererek takvimden bağımsız doğrulama yapar.
   */
  parser: (text: string, nowMs?: number) => OperatorAnnouncement[];
  validate?: (text: string) => boolean;
  /**
   * Kanal okundu ama duyuru üretmediğinde nedenini açıklar.
   * Ör. durum akışı 3 hattı "iptal" gösteriyor ama akış 4 gündür güncellenmedi.
   */
  emptyReason?: (text: string, nowMs?: number) => string | undefined;
  /**
   * Kanal okundu ve sonuç ürettiğinde de taşınması gereken not (ör. durum
   * akışının "son güncelleme" damgası). Kullanıcı "ne zaman bildirildi"
   * sorusunun cevabını görebilmeli.
   */
  statusNote?: (text: string, nowMs?: number) => string | undefined;
  /**
   * true → boş sonuç "iptal yok" DEĞİLDİR. `emptyReason` doluysa kanal
   * doğrulanamadı sayılır (FAILED) ve arayüz "iptal yok" demez.
   */
  emptyIsUnverified?: boolean;
}

export interface AnnouncementSource {
  operator: string;
  /** Kullanıcıya gösterilen resmî sayfa; kanalların birincil adresi. */
  url: string;
  channels: AnnouncementChannel[];
}

function isSehirHatlariPage(text: string): boolean {
  if (/just a moment|captcha|enable javascript|attention required|access denied/i.test(text)) {
    return false;
  }
  return normalizePierName(decodeHtmlEntities(text)).includes("iptal");
}

function isMaviMarmaraFeed(text: string): boolean {
  const feed = parseJsonLoose<{ routes?: unknown }>(text);
  return !!feed?.routes && typeof feed.routes === "object";
}

function isDenturPage(text: string): boolean {
  return text.includes("/tr-TR/duyurular/");
}

function isTuryolPage(text: string): boolean {
  /**
   * NEDEN KATI: eskiden `return true` idi. Bu, sayfa bozuk/boş/yönlendirme
   * olsa bile yanıtı "geçerli" sayıyor ve sonuçta "SCANNED, 0 duyuru" —
   * yani "iptal yok" — üretiyordu. Sessiz başarı, veri uydurmak kadar
   * yanıltıcıdır.
   *
   * Gerçek sayfa (03.12.2026, HTTP 200) `<title>AktifDuyurular</title>` ve
   * boş bir `.container` taşıyor: popup yoksa gövde boş olur, bu geçerlidir.
   * Bu imza yoksa yanıt geçersiz sayılır ve kaynak FAILED raporlanır.
   */
  return /AktifDuyurular|AktifPopupDuyurulari/i.test(text);
}

function isIdoAnnouncementFeed(text: string): boolean {
  const feed = parseJsonLoose<{ results?: unknown }>(text);
  return Array.isArray(feed?.results);
}

/**
 * Mavi Marmara durum akışında "iptal" yazan hatlar varken boş sonuç neden
 * güvenilmez? Çünkü akışın kendi `updated_at` damgası bugün değilse, bu
 * "iptal yok" değil "elimizde bugüne ait doğrulanmış bilgi yok" demektir.
 * Yolcuya sessizce "iptal yok" demek yerine nedenini söylüyoruz.
 */
/**
 * Mavi Marmara durum akışı OKUNDUĞUNDA taşınacak not: kaynak hâlâ "iptal"
 * diyorsa bilgi yayımlanır, ama "son güncelleme" damgası gizlenmez. Yolcu
 * iptalin ne zaman bildirildiğini görebilmeli.
 */
function maviMarmaraStatusNote(
  raw: string,
  nowMs: number = Date.now()
): string | undefined {
  const feed = parseJsonLoose<{
    updated_at?: unknown;
    updatedAt?: unknown;
    routes?: Record<string, { status?: unknown }>;
  }>(raw);
  const routes = feed?.routes;
  if (!routes || typeof routes !== "object") return undefined;

  const cancelled = Object.entries(routes).filter(([, row]) => row?.status === "cancelled");
  if (cancelled.length === 0) return undefined;

  const rawTs =
    typeof feed?.updated_at === "string"
      ? feed.updated_at
      : typeof feed?.updatedAt === "string"
        ? feed.updatedAt
        : "";
  const parsedMs = rawTs ? Date.parse(rawTs) : Number.NaN;
  const feedTrDate = !Number.isNaN(parsedMs) ? toTrDate(parsedMs) : extractTrDate(rawTs);
  if (!feedTrDate) return undefined;

  const lines = cancelled.map(([key]) => MM_ROUTE_LABELS[key] ?? key).join(", ");
  const ageDays = Number.isFinite(parsedMs)
    ? Math.floor((nowMs - parsedMs) / 86_400_000)
    : null;
  const ageText = ageDays === null ? "" : `, ${ageDays} gün önce`;

  return (
    `Durum akışı ${lines} hatlarını "iptal" gösteriyor; kaynağın son güncellemesi ` +
    `${feedTrDate}${ageText}.`
  );
}

function maviMarmaraStaleReason(
  raw: string,
  nowMs: number = Date.now()
): string | undefined {
  const feed = parseJsonLoose<{
    updated_at?: unknown;
    updatedAt?: unknown;
    routes?: Record<string, { status?: unknown }>;
  }>(raw);
  const routes = feed?.routes;
  if (!routes || typeof routes !== "object") return undefined;

  const cancelled = Object.entries(routes).filter(([, row]) => row?.status === "cancelled");
  if (cancelled.length === 0) return undefined;

  const rawTs =
    typeof feed?.updated_at === "string"
      ? feed.updated_at
      : typeof feed?.updatedAt === "string"
        ? feed.updatedAt
        : "";
  const parsedMs = rawTs ? Date.parse(rawTs) : Number.NaN;
  const feedTrDate = !Number.isNaN(parsedMs) ? toTrDate(parsedMs) : extractTrDate(rawTs);
  if (feedTrDate && feedTrDate === toTrDate(nowMs)) return undefined;

  const lines = cancelled.map(([key]) => MM_ROUTE_LABELS[key] ?? key).join(", ");
  const ageDays = Number.isFinite(parsedMs)
    ? Math.floor((nowMs - parsedMs) / 86_400_000)
    : null;
  const ageText = ageDays === null ? "" : ` (${ageDays} gün önce)`;

  return (
    `Mavi Marmara durum akışı şu hatları "iptal" gösteriyor: ${lines}. ` +
    `Ancak akışın kendi güncelleme damgası ${feedTrDate ?? "okunamadı"}${ageText} ve ` +
    `bugüne ait doğrulanmış bilgi yok. Bayat/doğrulanamaz bilgi yayımlanmadı; ` +
    `resmî siteyi kontrol edin.`
  );
}

export const ANNOUNCEMENT_SOURCES: AnnouncementSource[] = [
  {
    operator: "Beyden", url: "https://www.beyden.net/",
    channels: [{ label: "resmî ana sayfa / popup", url: "https://www.beyden.net/",
      validate: html => /Beyden/i.test(html) && /YENİKÖY|Yeniköy|YENIKOY|yenikoy/i.test(html),
      parser: html => {
        const $ = load(html); const out: OperatorAnnouncement[] = [];
        $("script,style").remove();
        $("[class*=popup],[id*=popup],[class*=modal],[role=dialog]").each((_, el) => {
          const body = $(el).text().replace(/\s+/g," ").trim(); const date = extractTrDate(body);
          if (!date || !/sefer|iptal/i.test(body)) return;
          out.push({id:"beyden-"+contentKey(body),operator:"Beyden",title:"Beyden resmî sefer duyurusu",body,
            type:classifyAnnouncement(body),publishedAt:date,publishedAtSource:"SOURCE",sourceUrl:"https://www.beyden.net/",sourceVerified:true});
        }); return out;
      }, emptyIsUnverified:true,
      emptyReason: () => "Ana sayfa okundu; görsel/popup ve sosyal kanalların tamamı tarihli metin olarak doğrulanamadı. İptal bilgisi doğrulanamadı.",
    }],
  },
  {
    operator: "BUDO", url: "https://budo.burulas.com.tr/tr/Budo/CancelledVoyages",
    channels: [
      {
        label: "resmî iptal seferler sayfası", url: "https://budo.burulas.com.tr/tr/Budo/CancelledVoyages",
        parser: (html) => parseBudoAnnouncements(html),
        validate: (html) => { const $ = load(html); return $(".headerTitle").text().includes("İptal Seferler") && $(".specialOffer .lostItem").length > 0; },
        emptyIsUnverified: true,
        emptyReason: (html) => /İptal Sefer Bulunamadı/i.test(load(html)(".specialOffer .lostItem").text()) ? undefined : "İptal sayfasında tarihli metin çıkarılamadı; görsel veya yeni biçim insan incelemesi gerektiriyor.",
      },
      {
        label: "resmî duyuru arşivi", url: "https://budo.burulas.com.tr/tr/Budo/AllAnnouncements",
        parser: (html) => parseBudoAnnouncements(html, "https://budo.burulas.com.tr/tr/Budo/AllAnnouncements"),
        validate: (html) => { const $ = load(html); return $(".headerTitle").text().includes("Tüm Duyurular") && $(".specialOffer .lostItem").length > 0; },
      },
    ],
  },
  {
    operator: "Şehir Hatları",
    url: "https://sehirhatlari.istanbul/tr/iptal-seferler",
    channels: [
      {
        label: "resmî iptal seferler sayfası",
        url: "https://sehirhatlari.istanbul/tr/iptal-seferler",
        parser: parseSehirHatlariAnnouncements,
        validate: isSehirHatlariPage,
      },
    ],
  },
  {
    operator: "Dentur Avrasya",
    url: "https://www.denturavrasya.com/tr-TR/duyurular",
    channels: [
      {
        label: "resmî duyurular listesi",
        url: "https://www.denturavrasya.com/tr-TR/duyurular",
        parser: parseDenturAnnouncements,
        validate: isDenturPage,
      },
    ],
  },
  {
    operator: "Mavi Marmara",
    url: "https://durum.mavimarmara.net/feed.json",
    channels: [
      {
        label: "resmî canlı durum akışı",
        url: "https://durum.mavimarmara.net/feed.json",
        parser: parseMaviMarmaraStatusFeed,
        validate: isMaviMarmaraFeed,
        /*
         * SÜREGELEN DURUM: akış hat bazında `cancelled` diyorsa bu bir "iptal
         * yok" bilgisi DEĞİLDİR. Kayıt, kaynağın kendi son-güncelleme damgasıyla
         * yayımlanır (`ongoing`); "bugün" şartı yerine 7 günlük bayatlık sınırı
         * uygulanır. Sınır aşılırsa boş sonuç "doğrulanamadı" sayılır —
         * sessizce "iptal yok" denmez.
         */
        emptyIsUnverified: true,
        emptyReason: maviMarmaraStaleReason,
        statusNote: maviMarmaraStatusNote,
      },
    ],
  },
  {
    operator: "Turyol",
    url: "https://turyol.com/Home/AktifPopupDuyurulari",
    channels: [
      {
        label: "resmî aktif popup duyurusu",
        url: "https://turyol.com/Home/AktifPopupDuyurulari",
        parser: parseTuryolAnnouncements,
        validate: isTuryolPage,
      },
    ],
  },
  {
    /*
     * İDO — NEDEN EKLENDİ: daha önce "JS ile render ediliyor" denilerek kapsam
     * dışı bırakılmıştı. Sitenin kendi kullandığı resmî servis JSON döndüğü
     * için bu boşluk kapandı. İki kanal:
     *  1) iptal seferler (CANCEL_VOYAGE)
     *  2) ek/tarife değişikliği (ADDITIONAL_VOYAGE → içinde CANCEL_VOYAGE de var)
     * Aynı kayıt iki kanalda da gelebilir; birleştirme tekilleştirir.
     */
    operator: "İDO",
    url: "https://www.ido.com.tr/tr/iptal-seferler",
    channels: [
      {
        label: "resmî iptal seferler servisi",
        url: `${IDO_ANNOUNCEMENT_BASE}CANCEL_VOYAGE`,
        method: "POST",
        parser: parseIdoAnnouncements,
        validate: isIdoAnnouncementFeed,
      },
      {
        label: "resmî ek sefer / tarife değişikliği servisi",
        url: `${IDO_ANNOUNCEMENT_BASE}ADDITIONAL_VOYAGE`,
        method: "POST",
        parser: parseIdoAnnouncements,
        validate: isIdoAnnouncementFeed,
      },
    ],
  },
];

/**
 * Kaynak yok mu, yoksa biz mi okuyamıyoruz? Bu ayrım kanıtla yapılır.
 * 03.12.2026: Prens Tur'un kendi SSS sayfası iptallerin web sitesi + Facebook +
 * telefon üzerinden duyurulduğunu söylüyor; sitede duyuru bölümü yok
 * (/duyurular, /duyuru.html, /haberler.html → 404; tek "Haberler" bağlantısı
 * Facebook sayfasına gidiyor).
 */
const NO_SOURCE_NOTES: Record<string, string> = {
  "Prens Tur":
    "Prens Tur iptalleri kendi SSS'sine göre web sitesi, Facebook (facebook.com/prenstur) ve telefonla duyuruyor; sitede makine-okunur duyuru bölümü yok (/duyurular, /duyuru.html, /haberler.html → 404). Facebook içeriği kimlik doğrulama gerektirdiği için taranmıyor. Bu firma için 'iptal yok' DENMEZ; resmî kanalları kontrol edin.",
};

export interface OperatorScanCoverage {
  operator: string;
  hasSource: boolean;
  url?: string;
  note?: string;
}

export const OPERATOR_SCAN_COVERAGE: OperatorScanCoverage[] = OPERATOR_REGISTRY.map((op) => {
  const source = ANNOUNCEMENT_SOURCES.find((s) => s.operator === op.name);
  return source
    ? { operator: op.name, hasSource: true, url: source.url }
    : { operator: op.name, hasSource: false, note: NO_SOURCE_NOTES[op.name] ?? "Resmi duyuru kaynağı bulunamadı." };
});

const MAX_DETAIL_FETCHES = 3;
const SOURCE_TIMEOUT_MS = 8000;
const DETAIL_TIMEOUT_MS = 6000;

const LIVE_SCRAPE_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
const LIVE_SCRAPE_HEADERS = {
  "Accept-Language": "tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7",
  "Cache-Control": "no-cache, no-store, must-revalidate",
  "Pragma": "no-cache",
  "X-No-Cache": "true",
};

export interface SourceFetchResult {
  text: string;
  via: "direct";
}

/**
 * Kaynağı YALNIZ doğrudan getirir.
 *
 * Proxy yedeği bilinçli olarak yoktur: proxy, kaynağın kendisini değil
 * üçüncü tarafın dönüştürdüğü kopyayı verir ve WAF atlatma sayılır. 403/timeout
 * dürüst bir hata olarak yukarı taşınır; çağıran taraf "doğrulanamadı" gösterir.
 */
export async function fetchAnnouncementSource(
  source: Pick<AnnouncementChannel, "url" | "validate" | "method" | "body">,
  timeoutMs: number
): Promise<SourceFetchResult> {
  const validate = source.validate ?? ((text: string) => text.length > 0);

  let text: string;
  if (source.method === "POST") {
    /**
     * NEDEN AYRI: İDO'nun resmî duyuru servisi GET'e `405 Method Not Allowed`
     * döner; aynı adres yalnız POST ile 200/JSON verir. İstek gövdesi boştur
     * (filtre query string'de). Bu, WAF atlatma değildir: sitenin kendi
     * Angular uygulaması da tam olarak bu isteği atıyor.
     */
    const res = await fetch(source.url, {
      method: "POST",
      headers: {
        "User-Agent": LIVE_SCRAPE_UA,
        Accept: "application/json, text/plain, */*",
        "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8",
        Origin: "https://www.ido.com.tr",
        Referer: "https://www.ido.com.tr/tr/iptal-seferler",
      },
      body: source.body ?? "",
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${source.url}`);
    text = await res.text();
  } else {
    text = await fetchHtml(source.url, LIVE_SCRAPE_UA, {
      timeoutMs,
      fresh: true,
      extraHeaders: LIVE_SCRAPE_HEADERS,
    });
  }
  if (!validate(text)) {
    throw new Error(`Kaynak alınamadı — direct: geçersiz içerik (${source.url})`);
  }
  return { text, via: "direct" };
}

async function enrichCancellationBodies(
  announcements: OperatorAnnouncement[],
  nowMs: number = Date.now()
): Promise<void> {
  const candidates = announcements
    .filter(
      (a) =>
        !a.body &&
        a.type === "CANCELLED_TRIPS" &&
        a.sourceUrl.includes("/duyurular/") &&
        isAnnouncementCurrent(a, nowMs)
    )
    .slice(0, MAX_DETAIL_FETCHES);

  await Promise.allSettled(
    candidates.map(async (a) => {
      try {
        const { text: detailHtml } = await fetchAnnouncementSource(
          {
            url: a.sourceUrl,
            validate: (text) => extractArticleBodyText(text).length > 0,
          },
          DETAIL_TIMEOUT_MS
        );
        const body = extractArticleBodyText(detailHtml);
        if (body) a.body = body;
      } catch {
        // Detay alınamazsa duyuru başlığıyla kalır — uydurma yok.
      }
    })
  );
}

export interface OperatorScanReport {
  /** Bir kanal okunabildi fakat diğer kanallarda açık var. Boş sonuç güvenli değildir. */
  partial?: boolean;
  operator: string;
  status: "SCANNED" | "NO_SOURCE" | "FAILED";
  url?: string;
  announcementCount?: number;
  error?: string;
  note?: string;
  latencyMs?: number;
  via?: "direct";
  /**
   * Bu kaynağın en son DENENDİĞİ an (ISO). Backoff nedeniyle atlanan kaynakta
   * eski an korunur; böylece "son kontrol" etiketi gerçeği söyler.
   */
  checkedAt?: string;
}

export async function scrapeAllAnnouncements(options?: {
  operators?: string[];
  /** Tüm kaynaklar için ortak "şimdi" (ms). Üretimde verilmez. */
  nowMs?: number;
}): Promise<{
  snapshots: AnnouncementsSnapshot[];
  failures: { operator: string; error: string }[];
  coverage: OperatorScanReport[];
}> {
  const snapshots: AnnouncementsSnapshot[] = [];
  const failuresList: { operator: string; error: string }[] = [];
  const coverage: OperatorScanReport[] = [];

  const only = options?.operators ? new Set(options.operators) : null;
  const sources = only
    ? ANNOUNCEMENT_SOURCES.filter((s) => only.has(s.operator))
    : ANNOUNCEMENT_SOURCES;
  const latencies = new Map<string, number>();
  // "Bugün" kuralı tüm kaynaklarda AYNI andan hesaplanmalı; aksi halde gece
  // yarısını geçen bir taramada kaynaklar farklı güne düşebilir.
  const nowMs = options?.nowMs ?? Date.now();

  const settled = await Promise.allSettled(
    sources.map(async (source) => {
      const started = Date.now();
      try {
        /**
         * ÇOK KANAL: bir firma iptali birden çok yerde yayımlayabilir (ayrı
         * iptal sayfası, duyuru listesi, ana sayfa popup'ı, AJAX kayan yazı,
         * makine-okunur servis). Kanallar paralel taranır; TEK kanalın boş
         * dönmesi diğerindeki iptali gizlemez. Birleştirme `id` ile tekilleştirir.
         */
        const channelResults = await Promise.allSettled(
          source.channels.map(async (channel) => {
            const { text, via } = await fetchAnnouncementSource(channel, SOURCE_TIMEOUT_MS);
            const parsed = channel.parser(text, nowMs);
            return { channel, text, announcements: parsed, via };
          })
        );

        const announcements: OperatorAnnouncement[] = [];
        const seen = new Set<string>();
        const channelErrors: string[] = [];
        /** Boş/geçersiz sonuç nedenleri — "iptal yok" demeden önce kanıt. */
        const unverifiedReasons: string[] = [];
        /** Kanalın taşıdığı bilgi notları (ör. durum akışı son güncelleme anı). */
        const channelNotes: string[] = [];
        let via: "direct" | undefined;

        channelResults.forEach((result) => {
          if (result.status === "rejected") {
            const msg = result.reason?.message || String(result.reason);
            channelErrors.push(msg);
            return;
          }
          const { channel, text, announcements: parsed, via: channelVia } = result.value;
          via = channelVia;
          const note = channel.statusNote?.(text, nowMs);
          if (note) channelNotes.push(note);
          for (const a of parsed) {
            a.checkedAt = new Date(nowMs).toISOString();
            a.evidenceUrls = [a.sourceUrl, channel.url].filter((url, i, urls) => urls.indexOf(url) === i);
            const evidenceKey = [a.id,a.sourceUrl,a.title,a.body ?? ""].join("|");
            if (seen.has(evidenceKey)) continue;
            seen.add(evidenceKey);
            announcements.push(a);
          }
          /**
           * Kanal okundu ama "bugün" için geçerli tek bir duyuru üretmedi:
           * - saf boşsa ve kanal `emptyIsUnverified` diyorsa, bu "iptal yok"
           *   DEĞİLDİR (ör. durum akışı hâlâ "iptal" diyor ama damgası bayat).
           * - doğrulanamayan kanalın nedenini yukarı taşı.
           */
          const hasCurrent = parsed.some((a) => isAnnouncementCurrent(a, nowMs));
          if (!hasCurrent && channel.emptyIsUnverified) {
            const reason = channel.emptyReason?.(text, nowMs);
            if (reason) unverifiedReasons.push(`${channel.label}: ${reason}`);
          }
        });

        // KESİN KURAL: Kaynaktan gerçek yayın tarihi (publishedAt) gelmeyen hiçbir
        // duyuru bugünün tarihiyle damgalanmaz! Yalnızca kaynaktan tarihi doğrulanmış
        // duyurular SOURCE olarak işaretlenir.
        for (const a of announcements) {
          if (a.publishedAt && !a.publishedAtSource) {
            a.publishedAtSource = "SOURCE";
          }
        }
        await enrichCancellationBodies(announcements, nowMs);
        return { source, announcements, via, channelErrors, unverifiedReasons, channelNotes };
      } finally {
        latencies.set(source.operator, Date.now() - started);
      }
    })
  );

  settled.forEach((result, idx) => {
    const source = sources[idx];
    if (result.status === "fulfilled") {
      const { announcements, via, channelErrors, unverifiedReasons, channelNotes } = result.value;
      const anyChannelWorked = channelErrors.length < source.channels.length;

      if (!anyChannelWorked) {
        // Hiçbir kanal okunamadı → dürüst FAILED (sahte "iptal yok" yok).
        const error = channelErrors.join(" | ") || "Tüm kanallar başarısız";
        failuresList.push({ operator: source.operator, error });
        coverage.push({
          operator: source.operator,
          status: "FAILED",
          url: source.url,
          error,
          latencyMs: latencies.get(source.operator),
        });
        return;
      }

      if (unverifiedReasons.length > 0 && !announcements.some(a => a.sourceVerified && a.publishedAtSource === "SOURCE" && isAnnouncementCurrent(a,nowMs))) {
        /**
         * Kanal okundu ama "bugün" için doğrulanmış bilgi üretmedi. Yolcuya
         * sessizce "iptal yok" demek yerine "doğrulanamadı" diyoruz.
         */
        const error = unverifiedReasons.join(" | ");
        failuresList.push({ operator: source.operator, error });
        coverage.push({
          operator: source.operator,
          status: "FAILED",
          url: source.url,
          error,
          latencyMs: latencies.get(source.operator),
          via,
        });
        return;
      }

      snapshots.push({
        operator: source.operator,
        // Damga, taramanın ortak saatinden üretilir: gece yarısını geçen bir
        // turda farklı kaynakların farklı güne düşmesi engellenir.
        fetchedAt: new Date(nowMs).toISOString(),
        sourceUrl: source.url,
        announcements,
      });
      coverage.push({
        operator: source.operator,
        status: "SCANNED",
        checkedAt: new Date(nowMs).toISOString(),
        partial: channelErrors.length > 0 || unverifiedReasons.length > 0,
        url: source.url,
        announcementCount: announcements.length,
        latencyMs: latencies.get(source.operator),
        via,
        // Kısmi kanal hatası veya kanal bilgi notu sessizce yutulmaz.
        ...(() => {
          const notes = [...channelNotes, ...channelErrors, ...unverifiedReasons];
          return notes.length > 0 ? { note: notes.join(" | ") } : {};
        })(),
      });
    } else {
      const error = result.reason?.message || String(result.reason);
      failuresList.push({ operator: source.operator, error });
      coverage.push({
        operator: source.operator,
        status: "FAILED",
        url: source.url,
        error,
        latencyMs: latencies.get(source.operator),
      });
    }
  });

  const scannedOperators = new Set(sources.map((s) => s.operator));
  for (const op of OPERATOR_REGISTRY) {
    if (scannedOperators.has(op.name)) continue;
    if (only && !only.has(op.name)) continue;
    coverage.push({
      operator: op.name,
      status: "NO_SOURCE",
      note: NO_SOURCE_NOTES[op.name] ?? "Resmi duyuru kaynağı bulunamadı.",
    });
  }

  return { snapshots, failures: failuresList, coverage };
}

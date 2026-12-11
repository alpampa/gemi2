import type { OperatorAnnouncement } from "@/lib/types/announcement";
import {
  dateKeyToDayIndex,
  getIstanbulDateParts,
  parseIsoDateKey,
  parseTrDateKey,
  toDateKey,
} from "@/lib/utils/istanbul-date";

const TR_MONTHS: Record<string, number> = {
  ocak: 1,
  şubat: 2,
  subat: 2,
  mart: 3,
  nisan: 4,
  mayıs: 5,
  mayis: 5,
  haziran: 6,
  temmuz: 7,
  ağustos: 8,
  agustos: 8,
  eylül: 9,
  eylul: 9,
  ekim: 10,
  kasım: 11,
  kasim: 11,
  aralık: 12,
  aralik: 12,
};

/** Metin içinde açıkça yazılmış GG.AA.YYYY tarihini çıkarır (uydurma yok). */
export function extractTrDate(value?: string): string | undefined {
  if (!value) return undefined;
  const m = value.match(/\b(\d{2})\.(\d{2})\.(20\d{2})\b/);
  if (!m) return undefined;
  return `${m[1]}.${m[2]}.${m[3]}`;
}

/**
 * SÜREGELEN DURUM BAYATLIK SINIRI (gün).
 *
 * Durum akışları (`ongoing`) son değişiklik damgasını taşır. Damga bugün
 * olmasa bile kaynak "iptal" diyorsa gösterilir; ama günlerce güncellenmemiş
 * bir durum akışına sonsuz güvenilmez. 7 gün, kaynağın kendi ritmini (neredeyse
 * her gün güncelleniyor) fazlasıyla aşan bir sınırdır.
 */
export const ONGOING_STATUS_MAX_AGE_DAYS = 7;

/**
 * Duyurunun güncel olup olmadığını belirler.
 * HAYATİ KURAL: İptal duyuruları (CANCELLATION / CANCELLED_TRIPS) yalnızca
 * açık bir yayın tarihine (publishedAt) sahipse VE bu tarih BUGÜNÜN İstanbul
 * tarihine (curKey) eşitse geçerli sayılır. Tarihsiz veya geçmiş tarihli
 * hiçbir iptal duyurusu kabul edilmez.
 *
 * İSTİSNA — süregelen durum (`ongoing`): kaynak bir OLAY değil DURUM
 * yayımlıyorsa (hat hâlâ "iptal"), damga son değişiklik anıdır. Bu durumda
 * "bugün" şartı yerine `ONGOING_STATUS_MAX_AGE_DAYS` sınırı uygulanır.
 */
export function isAnnouncementCurrent(
  announcement: Pick<
    OperatorAnnouncement,
    "title" | "body" | "type" | "publishedAt" | "ongoing"
  >,
  nowMs: number = Date.now()
): boolean {
  const text = `${announcement.title || ""} ${announcement.body || ""}`.toLowerCase();
  const nowParts = getIstanbulDateParts(nowMs);
  const currentYear = nowParts.year;
  const currentMonth = nowParts.month;
  const curKey = toDateKey(nowParts);
  const curDayIndex = dateKeyToDayIndex(curKey);

  const isCancelType =
    announcement.type === "CANCELLATION" || announcement.type === "CANCELLED_TRIPS";

  // 1. İptal duyurularında yayın tarihi ZORUNLUDUR ve BUGÜN olmalıdır.
  if (isCancelType && !announcement.publishedAt) {
    return false;
  }

  if (announcement.publishedAt) {
    const pubKey = announcement.publishedAt.includes(".")
      ? parseTrDateKey(announcement.publishedAt)
      : parseIsoDateKey(announcement.publishedAt);

    if (!pubKey) {
      if (isCancelType) return false;
    } else if (announcement.ongoing) {
      // Durum bildirimi: damga "son değişiklik"tir. Gelecekte olamaz, çok
      // eskiyemez. Kaynak hâlâ "iptal" dediği için tarih eşitliği aranmaz.
      const ageDays = curDayIndex - dateKeyToDayIndex(pubKey);
      if (ageDays < 0 || ageDays > ONGOING_STATUS_MAX_AGE_DAYS) return false;
    } else {
      const diffDays = curDayIndex - dateKeyToDayIndex(pubKey);
      if (isCancelType) {
        if (pubKey !== curKey) return false;
      } else {
        if (diffDays < 0 || diffDays > 14) return false;
      }
    }
  }

  // 2. Başlık veya gövdede geçen açık tarih tespiti
  const dateRegex =
    /(?:(\d{1,2})[-–\s]+)?(\d{1,2})\s*(ocak|şubat|subat|mart|nisan|mayıs|mayis|haziran|temmuz|ağustos|agustos|eylül|eylul|ekim|kasım|kasim|aralık|aralik)(?:\s*(\d{4}))?/i;
  const match = text.match(dateRegex);
  if (match) {
    const endDay = parseInt(match[2] || "0", 10);
    const month = TR_MONTHS[match[3]?.toLowerCase() || ""];
    const year = match[4] ? parseInt(match[4], 10) : currentYear;

    if (month && year && endDay) {
      const targetKey = year * 10000 + month * 100 + endDay;
      const diffDays = curDayIndex - dateKeyToDayIndex(targetKey);

      if (
        isCancelType ||
        announcement.type === "EXTRA_SERVICE"
      ) {
        if (targetKey !== curKey) return false;
      } else {
        if (diffDays > 3) return false;
      }
    }
  }

  if (text.includes("2023") || text.includes("2024") || text.includes("2025")) {
    return false;
  }

  if (
    text.includes("sevgililer gunu") ||
    text.includes("sevgililer günü") ||
    text.includes("yılbaşı") ||
    text.includes("yilbasi")
  ) {
    if (match) {
      const month = TR_MONTHS[match[3]?.toLowerCase() || ""];
      if (month && Math.abs(currentMonth - month) > 1) return false;
    } else {
      return false;
    }
  }

  if (
    text.includes("haziran") ||
    text.includes("temmuz") ||
    text.includes("ağustos") ||
    text.includes("agustos") ||
    text.includes("eylül") ||
    text.includes("eylul") ||
    text.includes("yaz tarifesine")
  ) {
    return false;
  }

  if (
    text.includes("projesi") ||
    text.includes("sunset tur") ||
    text.includes("türk gecesi") ||
    text.includes("turk gecesi") ||
    text.includes("mehtap turu") ||
    text.includes("ücretsiz geçiş hakkı") ||
    text.includes("kart kullanıcılarının") ||
    text.includes("otonom elektrikli")
  ) {
    return false;
  }

  return true;
}

export type AnnouncementCategoryFilter = "IC_HATLAR" | "ADALAR" | "BOGAZ" | "DIS_HATLAR" | "ALL";

const DIS_HAT_ANNOUNCEMENT_KEYWORDS = [
  "bursa",
  "armutlu",
  "mudanya",
  "bandırma",
  "bandirma",
  "yalova",
  "çınarcık",
  "cinarcik",
  "esenköy",
  "esenkoy",
  "kocadere",
  "avşa",
  "avsa",
  "marmara adası",
  "marmara adasi",
  "dış hat",
  "dis hat",
];

const ADALAR_ANNOUNCEMENT_KEYWORDS = [
  "ada seferler",
  "adalar",
  "büyükada",
  "buyukada",
  "heybeliada",
  "burgazada",
  "kınalıada",
  "kinaliada",
  "sedefadası",
  "sedefadasi",
  "maltepe",
];

const BOGAZ_ANNOUNCEMENT_KEYWORDS = [
  "boğaz",
  "bogaz",
  "üsküdar",
  "uskudar",
  "beşiktaş",
  "besiktas",
  "kuzguncuk",
  "çengelköy",
  "cengelkoy",
  "beykoz",
  "sarıyer",
  "sariyer",
  "rumeli kavağı",
  "anadolu kavağı",
  "istinye",
  "çubuklu",
  "emirgan",
  "bebek",
  "ortaköy",
  "ortakoy",
  "arnavutköy",
  "arnavutkoy",
  "kanlıca",
  "kanlica",
  "haliç",
  "halic",
  "eyüp",
  "eyup",
  "moda",
  "kadıköy",
  "kadikoy",
  "kabataş",
  "kabatas",
  "eminönü",
  "eminonu",
  "karaköy",
  "karakoy",
  "bostancı",
  "bostanci",
];

/**
 * Üst duyuru bandındaki duyurunun seçili hat kategorisiyle ilgili olup olmadığını
 * belirler; böylece Dış Hat (ör. Bursa–Armutlu) duyuruları Adalar/Boğaz sekmesini
 * işgal etmez. Hava durumu (`WEATHER`) duyuruları tüm hatları etkileyebilir.
 */
export function announcementMatchesCategory(
  announcement: Pick<OperatorAnnouncement, "operator" | "title" | "body" | "type">,
  category: AnnouncementCategoryFilter
): boolean {
  if (category === "ALL") return true;
  if (announcement.type === "WEATHER") return true;

  const text = `${announcement.title || ""} ${announcement.body || ""}`.toLocaleLowerCase("tr-TR");
  const declared = "categories" in announcement ? (announcement as { categories?: AnnouncementCategoryFilter[] }).categories : undefined;
  if (declared) return declared.includes(category);
  const categories = new Set<AnnouncementCategoryFilter>();
  for (const line of text.split(/[\n;]+/).filter(Boolean)) {
    const hasDisHat = DIS_HAT_ANNOUNCEMENT_KEYWORDS.some((kw) => line.includes(kw));
    const hasAdalar = ADALAR_ANNOUNCEMENT_KEYWORDS.some((kw) => line.includes(kw));
    const hasBogaz = BOGAZ_ANNOUNCEMENT_KEYWORDS.some((kw) => line.includes(kw));
    if (hasDisHat) categories.add("DIS_HATLAR");
    else if (hasAdalar) categories.add("ADALAR");
    else if (hasBogaz) categories.add(/boğaz|bogaz|beykoz|sarıyer|sariyer|istinye|çubuklu|cubuklu|emirgan|bebek|ortaköy|ortakoy|arnavutköy|arnavutkoy|kanlıca|kanlica|kuzguncuk|çengelköy|cengelkoy|kavağı|kavagi/.test(line) ? "BOGAZ" : "IC_HATLAR");
    if (/boğaz|bogaz/.test(line)) categories.add("BOGAZ");
  }
  // Bir işletmeci birden çok kategoride çalışabilir. İşletmeci adına göre
  // tahmin yapılmaz; belirsiz kapsam yalnız Tüm hatlar incelemesinde görünür.
  return categories.has(category);
}

import * as cheerio from "cheerio";
import { getErrorMessage } from "@/lib/utils/errors";

/**
 * TURYOL — RESMÎ TARİFE SERVİSİNDEN CANLI ÇEKİCİ
 *
 * Kaynak: POST https://www.turyol.com/Home/Tarifeler
 *
 * DÜRÜSTLÜK KURALLARI (AGENTS.md):
 *  - Tablodaki 3 sütun (`HAFTAİÇİ`, `CUMARTESİ`, `PAZAR`) doğrudan ayrı ayrı
 *    okunur; frekans tahmini yapılmaz.
 *  - Ücret bilgisi yanıt sayfasındaki resmî başlıktan (`Tam : ... TL` veya
 *    `Kurumsal Bilet : ... TL`) okunur.
 *  - Herhangi bir hat alınamazsa veya 3 sütunun tamamı boşsa hata raporlanır;
 *    kısmi veriyle snapshot ezilmez.
 */

export interface TuryolRouteDefinition {
  mainHatTuruId: string;
  kalkisVal: string;
  varisId: string;
  origin: string;
  destination: string;
  category: "BOGAZ" | "ADALAR";
}

export interface TuryolScrapedRoute extends TuryolRouteDefinition {
  weekdayTimes: string[];
  saturdayTimes: string[];
  sundayTimes: string[];
  price?: string;
}

export interface TuryolScheduleFile {
  operator: "Turyol";
  sourceUrl: string;
  generatedAt: string;
  failures: { route: string; error: string }[];
  routes: TuryolScrapedRoute[];
}

export const TURYOL_TIMETABLE_URL = "https://www.turyol.com/Home/Tarifeler";

export const TURYOL_ROUTE_DEFINITIONS: TuryolRouteDefinition[] = [
  // Şehiriçi (Boğaz)
  { mainHatTuruId: "1", kalkisVal: "1_101_2_102", varisId: "104", origin: "Karaköy", destination: "Kadıköy", category: "BOGAZ" },
  { mainHatTuruId: "1", kalkisVal: "1_101_4_104", varisId: "102", origin: "Kadıköy", destination: "Karaköy", category: "BOGAZ" },
  { mainHatTuruId: "1", kalkisVal: "1_101_1_101", varisId: "104", origin: "Eminönü", destination: "Kadıköy", category: "BOGAZ" },
  { mainHatTuruId: "1", kalkisVal: "1_101_4_104", varisId: "101", origin: "Kadıköy", destination: "Eminönü", category: "BOGAZ" },
  { mainHatTuruId: "1", kalkisVal: "1_101_3_103", varisId: "101", origin: "Üsküdar", destination: "Eminönü", category: "BOGAZ" },
  { mainHatTuruId: "1", kalkisVal: "1_101_1_101", varisId: "103", origin: "Eminönü", destination: "Üsküdar", category: "BOGAZ" },
  { mainHatTuruId: "1", kalkisVal: "1_101_3_103", varisId: "102", origin: "Üsküdar", destination: "Karaköy", category: "BOGAZ" },
  { mainHatTuruId: "1", kalkisVal: "1_101_2_102", varisId: "103", origin: "Karaköy", destination: "Üsküdar", category: "BOGAZ" },
  // Adalar
  { mainHatTuruId: "3", kalkisVal: "3_103_1_101", varisId: "116", origin: "Eminönü", destination: "Büyükada", category: "ADALAR" },
  { mainHatTuruId: "3", kalkisVal: "3_103_1_101", varisId: "118", origin: "Eminönü", destination: "Heybeliada", category: "ADALAR" },
  { mainHatTuruId: "3", kalkisVal: "3_103_1_101", varisId: "117", origin: "Eminönü", destination: "Kınalıada", category: "ADALAR" },
  { mainHatTuruId: "3", kalkisVal: "3_103_2_102", varisId: "116", origin: "Karaköy", destination: "Büyükada", category: "ADALAR" },
  { mainHatTuruId: "3", kalkisVal: "3_103_4_104", varisId: "116", origin: "Kadıköy", destination: "Büyükada", category: "ADALAR" },
  { mainHatTuruId: "3", kalkisVal: "3_103_4_104", varisId: "118", origin: "Kadıköy", destination: "Heybeliada", category: "ADALAR" },
  { mainHatTuruId: "3", kalkisVal: "3_103_4_104", varisId: "117", origin: "Kadıköy", destination: "Kınalıada", category: "ADALAR" },
  { mainHatTuruId: "3", kalkisVal: "3_103_16_116", varisId: "101", origin: "Büyükada", destination: "Eminönü", category: "ADALAR" },
  { mainHatTuruId: "3", kalkisVal: "3_103_16_116", varisId: "104", origin: "Büyükada", destination: "Kadıköy", category: "ADALAR" },
  { mainHatTuruId: "3", kalkisVal: "3_103_18_118", varisId: "101", origin: "Heybeliada", destination: "Eminönü", category: "ADALAR" },
  { mainHatTuruId: "3", kalkisVal: "3_103_18_118", varisId: "104", origin: "Heybeliada", destination: "Kadıköy", category: "ADALAR" },
  { mainHatTuruId: "3", kalkisVal: "3_103_17_117", varisId: "101", origin: "Kınalıada", destination: "Eminönü", category: "ADALAR" },
  { mainHatTuruId: "3", kalkisVal: "3_103_17_117", varisId: "104", origin: "Kınalıada", destination: "Kadıköy", category: "ADALAR" },
];

const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function parseTuryolTarifeHtml(html: string): {
  weekdayTimes: string[];
  saturdayTimes: string[];
  sundayTimes: string[];
  price?: string;
} {
  const $ = cheerio.load(html);
  const weekdayTimes: string[] = [];
  const saturdayTimes: string[] = [];
  const sundayTimes: string[] = [];

  $("table tr").each((_, tr) => {
    const tds = $(tr).find("td");
    if (tds.length < 3) return;
    const w = $(tds[0]).text().replace(/\s+/g, " ").trim();
    const s = $(tds[1]).text().replace(/\s+/g, " ").trim();
    const u = $(tds[2]).text().replace(/\s+/g, " ").trim();
    if (HHMM_RE.test(w)) weekdayTimes.push(w);
    if (HHMM_RE.test(s)) saturdayTimes.push(s);
    if (HHMM_RE.test(u)) sundayTimes.push(u);
  });

  const bodyText = $("body").text().replace(/\s+/g, " ").trim();
  const priceMatch = bodyText.match(/(?:Tam|Kurumsal Bilet)\s*:\s*(\d+(?:[.,]\d+)?)\s*TL/i);
  const price = priceMatch ? `${priceMatch[1]} ₺` : undefined;

  return { weekdayTimes, saturdayTimes, sundayTimes, price };
}

export async function fetchTuryolRouteHtml(def: TuryolRouteDefinition): Promise<string> {
  const body = `MainHatTuruId=${def.mainHatTuruId}&TarifeKalkisId=${def.kalkisVal}&TarifeVarisId=${def.varisId}`;
  const res = await fetch(TURYOL_TIMETABLE_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": "Vapur-Sync-Agent/3.0 (resmi turyol.com tarife dogrulama)",
    },
    body,
    cache: "no-store",
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`Turyol HTTP ${res.status}`);
  return await res.text();
}

export async function scrapeAllTuryolSchedules(options?: {
  fetchRouteHtml?: (def: TuryolRouteDefinition) => Promise<string>;
}): Promise<{
  routes: TuryolScrapedRoute[];
  failures: { route: string; error: string }[];
}> {
  const fetchHtml = options?.fetchRouteHtml ?? fetchTuryolRouteHtml;
  const routes: TuryolScrapedRoute[] = [];
  const failures: { route: string; error: string }[] = [];

  for (const def of TURYOL_ROUTE_DEFINITIONS) {
    const label = `${def.origin}->${def.destination}`;
    try {
      const html = await fetchHtml(def);
      const parsed = parseTuryolTarifeHtml(html);
      const total =
        parsed.weekdayTimes.length + parsed.saturdayTimes.length + parsed.sundayTimes.length;
      if (total === 0) {
        failures.push({
          route: label,
          error: "Sayfa alındı ama 0 sefer saati ayrıştırıldı (sayfa yapısı değişmiş olabilir)",
        });
        continue;
      }
      routes.push({
        ...def,
        ...parsed,
      });
    } catch (err: unknown) {
      failures.push({ route: label, error: getErrorMessage(err, "Bilinmeyen hata") });
    }
  }

  return { routes, failures };
}

import * as cheerio from "cheerio";
import { getErrorMessage } from "@/lib/utils/errors";

/**
 * MAVİ MARMARA — RESMÎ SİTEDEN CANLI TARİFE ÇEKİCİ
 *
 * Kaynak: https://mavimarmara.net/tarifeler/* ve ana sayfa ücret/süre bloğu.
 *
 * DÜRÜSTLÜK KURALLARI (AGENTS.md):
 *  - Yalnızca resmî HTML tablolarında yazılı saatler ve notlar ayrıştırılır.
 *  - Herhangi bir sayfa alınamazsa veya beklenen tablodan 0 satır çıkarsa
 *    bu bir HATA olarak raporlanır; kısmi veriyle dosya ezilmez.
 *  - `*` işaretli seferler sayfa alt notuna göre "PAZAR VE RESMİ TATİL
 *    GÜNLERİ YAPILMAZ" olarak işaretlenir.
 */

export interface MaviMarmaraTableRow {
  time: string;
  starred: boolean;
  routeOrArrival: string;
}

export interface MaviMarmaraRouteSnapshot {
  key: string;
  origin: string;
  destination: string;
  sourceUrl: string;
  seasonLabel?: string;
  rows: MaviMarmaraTableRow[];
}

export interface MaviMarmaraScheduleFile {
  operator: "Mavi Marmara";
  sourceBase: string;
  generatedAt: string;
  /** Ana sayfadan okunan resmî Bostancı–Adalar Tam İstanbulkart ücreti (örn. "151,23 ₺") */
  bostanciAdalarFare?: string;
  fareSourceUrl: string;
  failures: { route: string; error: string }[];
  routes: MaviMarmaraRouteSnapshot[];
}

export const MAVI_MARMARA_HOME_URL = "https://mavimarmara.net/";

export const MAVI_MARMARA_ROUTE_ENDPOINTS = [
  // Bostancı ↔ Adalar (Güz/Kış ana hatları)
  { key: "bostanci-buyukada", origin: "Bostancı", destination: "Büyükada", url: "https://mavimarmara.net/tarifeler/bostanci-buyukada/" },
  { key: "bostanci-heybeliada", origin: "Bostancı", destination: "Heybeliada", url: "https://mavimarmara.net/tarifeler/bostanci-heybeliada/" },
  { key: "bostanci-kinaliada", origin: "Bostancı", destination: "Kınalıada", url: "https://mavimarmara.net/tarifeler/bostanci-kinaliada/" },
  { key: "bostanci-burgazada", origin: "Bostancı", destination: "Burgazada", url: "https://mavimarmara.net/tarifeler/bostanci-burgazada/" },
  { key: "buyukada-bostanci", origin: "Büyükada", destination: "Bostancı", url: "https://mavimarmara.net/tarifeler/buyukada-bostanci/" },
  { key: "heybeliada-bostanci", origin: "Heybeliada", destination: "Bostancı", url: "https://mavimarmara.net/tarifeler/heybeliada-bostanci/" },
  { key: "burgazada-bostanci", origin: "Burgazada", destination: "Bostancı", url: "https://mavimarmara.net/tarifeler/burgazada-bostanci/" },
  { key: "kinaliada-bostanci", origin: "Kınalıada", destination: "Bostancı", url: "https://mavimarmara.net/tarifeler/kinaliada-bostanci/" },
  { key: "kinaliada-burgazada", origin: "Kınalıada", destination: "Burgazada", url: "https://mavimarmara.net/tarifeler/kinaliada-burgazada/" },
  // Turizm hatları (Beşiktaş / Kabataş / Eminönü ↔ Heybeliada / Büyükada)
  { key: "besiktas-buyukada", origin: "Beşiktaş", destination: "Büyükada", url: "https://mavimarmara.net/tarifeler/besiktas-buyukada/" },
  { key: "besiktas-heybeliada", origin: "Beşiktaş", destination: "Heybeliada", url: "https://mavimarmara.net/tarifeler/besiktas-heybeliada/" },
  { key: "kabatas-buyukada", origin: "Kabataş", destination: "Büyükada", url: "https://mavimarmara.net/tarifeler/kabatas-buyukada/" },
  { key: "kabatas-heybeliada", origin: "Kabataş", destination: "Heybeliada", url: "https://mavimarmara.net/tarifeler/kabatas-heybeliada/" },
  { key: "eminonu-buyukada", origin: "Eminönü", destination: "Büyükada", url: "https://mavimarmara.net/tarifeler/eminonu-buyukada/" },
  { key: "eminonu-heybeliada", origin: "Eminönü", destination: "Heybeliada", url: "https://mavimarmara.net/tarifeler/eminonu-heybeliada/" },
  { key: "buyukada-besiktas", origin: "Büyükada", destination: "Beşiktaş", url: "https://mavimarmara.net/tarifeler/buyukada-besiktas/" },
  { key: "buyukada-kabatas", origin: "Büyükada", destination: "Kabataş", url: "https://mavimarmara.net/tarifeler/buyukada-kabatas/" },
  { key: "buyukada-eminonu", origin: "Büyükada", destination: "Eminönü", url: "https://mavimarmara.net/tarifeler/buyukada-eminonu/" },
  { key: "heybeliada-besiktas", origin: "Heybeliada", destination: "Beşiktaş", url: "https://mavimarmara.net/tarifeler/heybeliada-besiktas/" },
  { key: "heybeliada-kabatas", origin: "Heybeliada", destination: "Kabataş", url: "https://mavimarmara.net/tarifeler/heybeliada-kabatas/" },
  { key: "heybeliada-eminonu", origin: "Heybeliada", destination: "Eminönü", url: "https://mavimarmara.net/tarifeler/heybeliada-eminonu/" },
] as const;

const TIME_WITH_STAR_RE = /^(\*)?\s*([01]\d|2[0-3]):([0-5]\d)$/;

export function parseMaviMarmaraRouteHtml(html: string): {
  seasonLabel?: string;
  rows: MaviMarmaraTableRow[];
} {
  const $ = cheerio.load(html);
  const bodyText = $(".entry-content, main, [data-elementor-type='wp-page']")
    .text()
    .replace(/\s+/g, " ")
    .trim();
  const seasonMatch = bodyText.match(/20\d{2}\s+(?:KIŞ|YAZ|GÜZ|BAHAR)\s+TARİFESİ/i);

  const rows: MaviMarmaraTableRow[] = [];
  $("table tr").each((_, tr) => {
    const cells = $(tr)
      .find("td")
      .map((__, td) => $(td).text().replace(/\s+/g, " ").trim())
      .get();
    if (cells.length < 2) return;

    const m = cells[0].match(TIME_WITH_STAR_RE);
    if (!m) return;

    rows.push({
      time: `${m[2]}:${m[3]}`,
      starred: Boolean(m[1]),
      routeOrArrival: cells[1],
    });
  });

  return {
    seasonLabel: seasonMatch?.[0]?.toUpperCase(),
    rows,
  };
}

export function parseMaviMarmaraHomeFare(html: string): string | undefined {
  const $ = cheerio.load(html);
  const text = $("body").text().replace(/\s+/g, " ").trim();
  const match = text.match(/Tam\s+Geçiş\s*:\s*(\d{2,4},\d{2})\s*TL/i);
  return match ? `${match[1]} ₺` : undefined;
}

const FETCH_HEADERS = {
  "User-Agent": "Vapur-Sync-Agent/3.0 (resmi mavimarmara.net tarife dogrulama)",
  Accept: "text/html,application/xhtml+xml",
};

export async function fetchMaviMarmaraPage(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: FETCH_HEADERS,
    cache: "no-store",
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.text();
}

export async function scrapeAllMaviMarmaraSchedules(options?: {
  fetchHtml?: (url: string) => Promise<string>;
}): Promise<{
  bostanciAdalarFare?: string;
  routes: MaviMarmaraRouteSnapshot[];
  failures: { route: string; error: string }[];
}> {
  const fetchHtml = options?.fetchHtml ?? fetchMaviMarmaraPage;
  const failures: { route: string; error: string }[] = [];
  const routes: MaviMarmaraRouteSnapshot[] = [];

  let bostanciAdalarFare: string | undefined;
  try {
    const homeHtml = await fetchHtml(MAVI_MARMARA_HOME_URL);
    bostanciAdalarFare = parseMaviMarmaraHomeFare(homeHtml);
  } catch (err: unknown) {
    failures.push({
      route: "ana-sayfa-ucret",
      error: getErrorMessage(err, "Ana sayfa alınamadı"),
    });
  }

  for (const endpoint of MAVI_MARMARA_ROUTE_ENDPOINTS) {
    try {
      const html = await fetchHtml(endpoint.url);
      const parsed = parseMaviMarmaraRouteHtml(html);
      if (parsed.rows.length === 0) {
        failures.push({
          route: endpoint.key,
          error: "Sayfa alındı ama 0 sefer satırı ayrıştırıldı (sayfa yapısı değişmiş olabilir)",
        });
        continue;
      }
      routes.push({
        key: endpoint.key,
        origin: endpoint.origin,
        destination: endpoint.destination,
        sourceUrl: endpoint.url,
        seasonLabel: parsed.seasonLabel,
        rows: parsed.rows,
      });
    } catch (err: unknown) {
      failures.push({
        route: endpoint.key,
        error: getErrorMessage(err, "Bilinmeyen hata"),
      });
    }
  }

  return { bostanciAdalarFare, routes, failures };
}

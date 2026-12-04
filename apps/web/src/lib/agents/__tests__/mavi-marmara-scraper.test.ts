import { describe, expect, it } from "vitest";
import {
  parseMaviMarmaraHomeFare,
  parseMaviMarmaraRouteHtml,
  scrapeAllMaviMarmaraSchedules,
  MAVI_MARMARA_ROUTE_ENDPOINTS,
} from "@/lib/agents/mavi-marmara-scraper";

describe("mavi-marmara-scraper", () => {
  it("Bostancı tablosundan yıldızlı ve normal seferleri ayrıştırır", () => {
    const html = `
      <main>
        <h2>2026 KIŞ TARİFESİ</h2>
        <table>
          <tr><th>SAAT</th><th>VARIŞ GÜZERGAHI</th></tr>
          <tr><td>*07:10</td><td>HEYBELİADA - BÜYÜKADA</td></tr>
          <tr><td>08:05</td><td>HEYBELİADA - BÜYÜKADA</td></tr>
          <tr><td>09:00</td><td>BÜYÜKADA - HEYBELİADA</td></tr>
        </table>
      </main>
    `;
    const parsed = parseMaviMarmaraRouteHtml(html);
    expect(parsed.seasonLabel).toBe("2026 KIŞ TARİFESİ");
    expect(parsed.rows).toEqual([
      { time: "07:10", starred: true, routeOrArrival: "HEYBELİADA - BÜYÜKADA" },
      { time: "08:05", starred: false, routeOrArrival: "HEYBELİADA - BÜYÜKADA" },
      { time: "09:00", starred: false, routeOrArrival: "BÜYÜKADA - HEYBELİADA" },
    ]);
  });

  it("Turizm tablosundan kalkış ve varış saatlerini ayrıştırır", () => {
    const html = `
      <main>
        <table>
          <tr><th>KABATAŞ KALKIŞ</th><th>BÜYÜKADA VARIŞ</th></tr>
          <tr><td>09:45</td><td>11:15</td></tr>
          <tr><td>11:45</td><td>13:15</td></tr>
        </table>
      </main>
    `;
    const parsed = parseMaviMarmaraRouteHtml(html);
    expect(parsed.rows).toEqual([
      { time: "09:45", starred: false, routeOrArrival: "11:15" },
      { time: "11:45", starred: false, routeOrArrival: "13:15" },
    ]);
  });

  it("ana sayfadan Tam Geçiş ücretini okur", () => {
    const html = `<body><p>BOSTANCI - ADALAR ÜCRET TARİFESİ / İstanbul Kart: Tam Geçiş : 151,23 TL</p></body>`;
    expect(parseMaviMarmaraHomeFare(html)).toBe("151,23 ₺");
  });

  it("bir hat 0 satır döndürürse failures içine yazar", async () => {
    const result = await scrapeAllMaviMarmaraSchedules({
      fetchHtml: async (url) => {
        if (url === "https://mavimarmara.net/") return "<p>Tam Geçiş : 151,23 TL</p>";
        if (url === MAVI_MARMARA_ROUTE_ENDPOINTS[0].url) return "<table></table>";
        return "<table><tr><td>10:00</td><td>DİREKT BOSTANCI</td></tr></table>";
      },
    });
    expect(result.bostanciAdalarFare).toBe("151,23 ₺");
    expect(result.failures.length).toBe(1);
    expect(result.failures[0].route).toBe(MAVI_MARMARA_ROUTE_ENDPOINTS[0].key);
  });
});

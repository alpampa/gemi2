import { describe, expect, it } from "vitest";
import {
  parseTuryolTarifeHtml,
  scrapeAllTuryolSchedules,
  TURYOL_ROUTE_DEFINITIONS,
} from "@/lib/agents/turyol-scraper";

describe("turyol-scraper", () => {
  it("3 sütunlu tabloyu (Hafta İçi / Cumartesi / Pazar) ve ücreti ayrıştırır", () => {
    const html = `
      <body>
        <div>Eminönü İskele Kalkış / Büyükada Tam : 230 TL</div>
        <table>
          <tr><th>HAFTAİÇİ</th><th>CUMARTESİ</th><th>PAZAR</th></tr>
          <tr><td>10:40</td><td>10:40</td><td>10:40</td></tr>
          <tr><td></td><td>13:40</td><td>13:40</td></tr>
        </table>
      </body>
    `;
    const parsed = parseTuryolTarifeHtml(html);
    expect(parsed.price).toBe("230 ₺");
    expect(parsed.weekdayTimes).toEqual(["10:40"]);
    expect(parsed.saturdayTimes).toEqual(["10:40", "13:40"]);
    expect(parsed.sundayTimes).toEqual(["10:40", "13:40"]);
  });

  it("0 saat dönen hattı failures içine yazar", async () => {
    const result = await scrapeAllTuryolSchedules({
      fetchRouteHtml: async (def) => {
        if (def.origin === "Karaköy" && def.destination === "Kadıköy") {
          return "<table></table>";
        }
        return "<div>Kurumsal Bilet : 65 TL</div><table><tr><td>07:00</td><td></td><td></td></tr></table>";
      },
    });
    expect(result.failures).toHaveLength(1);
    expect(result.failures[0].route).toBe("Karaköy->Kadıköy");
    expect(result.routes).toHaveLength(TURYOL_ROUTE_DEFINITIONS.length - 1);
  });
});

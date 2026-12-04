import { describe, it } from "vitest";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  MAVI_MARMARA_HOME_URL,
  scrapeAllMaviMarmaraSchedules,
  type MaviMarmaraScheduleFile,
} from "@/lib/agents/mavi-marmara-scraper";

/**
 * GERÇEK VERİ ÜRETİCİ (Mavi Marmara):
 * `GENERATE_MAVI_MARMARA=1 npx vitest run src/lib/agents/__tests__/generate-mavi-marmara-data.test.ts`
 * çalıştırınca mavimarmara.net resmî tarife sayfalarını canlı çeker, parse eder
 * ve src/lib/data/mavi-marmara-schedules.json dosyasını YENİDEN yazar.
 *
 * Varsayılan (env yokken) bu test HİÇBİR ŞEY yapmaz → CI/push sırasında
 * ağ çağrısı yapılmaz.
 */
describe("mavi marmara üretici", () => {
  it(
    "canlı veriyi çekip JSON üretir (env ile)",
    async () => {
      if (process.env.GENERATE_MAVI_MARMARA !== "1") return;

      const { bostanciAdalarFare, routes, failures } = await scrapeAllMaviMarmaraSchedules();

      if (failures.length > 0 || !bostanciAdalarFare) {
        throw new Error(
          `Mavi Marmara üretimi başarısız (${routes.length} hat, fare=${bostanciAdalarFare ?? "YOK"}); dosya DEĞİŞTİRİLMEDİ: ${JSON.stringify(failures)}`,
        );
      }

      const payload: MaviMarmaraScheduleFile = {
        operator: "Mavi Marmara",
        sourceBase: "https://mavimarmara.net/tarifeler/*",
        generatedAt: new Date().toISOString(),
        bostanciAdalarFare,
        fareSourceUrl: MAVI_MARMARA_HOME_URL,
        failures,
        routes,
      };

      const outPath = fileURLToPath(
        new URL("../../data/mavi-marmara-schedules.json", import.meta.url),
      );
      writeFileSync(outPath, JSON.stringify(payload, null, 2) + "\n", "utf-8");
    },
    180_000,
  );
});

import { describe, it } from "vitest";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  TURYOL_TIMETABLE_URL,
  scrapeAllTuryolSchedules,
  type TuryolScheduleFile,
} from "@/lib/agents/turyol-scraper";

/**
 * GERÇEK VERİ ÜRETİCİ (Turyol):
 * `GENERATE_TURYOL=1 npm test -- src/lib/agents/__tests__/generate-turyol-data.test.ts`
 * çalıştırınca turyol.com/Home/Tarifeler servisini canlı sorgular ve
 * src/lib/data/turyol-scraped.json dosyasını YENİDEN yazar.
 *
 * Varsayılan (env yokken) bu test HİÇBİR ŞEY yapmaz → CI/push sırasında ağ çağrısı yok.
 */
describe("turyol üretici", () => {
  it(
    "canlı veriyi çekip JSON üretir (env ile)",
    async () => {
      if (process.env.GENERATE_TURYOL !== "1") return;

      const { routes, failures } = await scrapeAllTuryolSchedules();
      if (failures.length > 0) {
        throw new Error(
          `Turyol üretimi kısmen başarısız (${routes.length} hat); dosya DEĞİŞTİRİLMEDİ: ${JSON.stringify(failures)}`,
        );
      }

      const payload: TuryolScheduleFile = {
        operator: "Turyol",
        sourceUrl: TURYOL_TIMETABLE_URL,
        generatedAt: new Date().toISOString(),
        failures,
        routes,
      };

      const outPath = fileURLToPath(
        new URL("../../data/turyol-scraped.json", import.meta.url),
      );
      writeFileSync(outPath, JSON.stringify(payload, null, 2) + "\n", "utf-8");
    },
    180_000,
  );
});

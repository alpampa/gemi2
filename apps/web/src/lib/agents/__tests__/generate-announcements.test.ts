import { describe, it } from "vitest";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { scrapeAllAnnouncements } from "@/lib/agents/announcements-agent";
import type { AnnouncementsSnapshotFile } from "@/lib/agents/data-snapshot-store";

/**
 * DUYURU SNAPSHOT ÜRETİCİ:
 * `GENERATE_ANNOUNCEMENTS=1 npx vitest run src/lib/agents/__tests__/generate-announcements.test.ts`
 * (`npm run collect:announcements` bunu sarmalar) resmi duyuru sayfalarını canlı
 * çeker ve src/lib/agents/data-snapshots/announcements.json dosyasını günceller.
 * env yokken test hiçbir şey yapmaz (CI'da ağ çağrısı yok).
 */
describe("duyuru üretici", () => {
  /**
   * NEDEN açık süre: bu bir birim testi değil, canlı ağ üreticisidir.
   * Kaynak başına 8 sn zaman aşımı var ve birden çok resmî site paralel
   * çekiliyor; toplam süre kaçınılmaz olarak vitest'in 5 sn'lik varsayılanını
   * aşıyor. Bu satır olmadan gecelik senkron iş akışı her gece
   * "Test timed out in 5000ms" ile düşüyor ve tarife verisi hiç yenilenmiyordu
   * (20–26 Kasım 2026 arası 8 koşu üst üste kırmızı).
   */
  it(
    "canlı duyuruları çekip snapshot üretir (env ile)",
    async () => {
      if (process.env.GENERATE_ANNOUNCEMENTS !== "1") return;

      const outPath = fileURLToPath(
        new URL("../data-snapshots/announcements.json", import.meta.url)
      );

      /**
       * BİRLEŞTİRME (neden var):
       * Tarama kısmi başarılı olabilir: bir kaynak erişilebilir, diğeri
       * erişilemez. Dosya tümden yeniden yazıldığında, erişilemeyen kaynağın
       * ÖNCEKİ TURDA doğrulanmış kayıtları SİLİNİYORDU. Gerçek olay: Şehir
       * Hatları verisi yalnızca Türkiye'deki bir ağdan toplanabiliyor (yurt
       * dışı veri merkezleri Cloudflare doğrulamasına takılıyor); gecelik CI
       * koşusu bu kaynağı kaybettiğinde yerel toplayıcının ürettiği doğru
       * kayıtları da siliyordu.
       *
       * Kural: bu turda BAŞARILI olan kaynağın verisi tazelenir; BAŞARISIZ
       * kaynağın eski kaydı olduğu gibi (kendi `fetchedAt` damgasıyla) korunur.
       * Eski veriyi "güncel" göstermiyoruz: tazelik kapısı ve yayın kapısı
       * (`publishedAt === bugün`) bunu zaten eler.
       *
       * NOT: gerçek toplayıcı ÇALIŞMA AĞACI üzerinde çalışır. Sonradan
       * `git checkout` yaptıysanız dosya HEAD'deki sürümden türetilir; bu
       * yüzden birleştirme diskteki güncel dosyadan okunur (git'ten değil).
       */
      const previous: AnnouncementsSnapshotFile | null =
        existsSync(outPath)
          ? (JSON.parse(readFileSync(outPath, "utf-8")) as AnnouncementsSnapshotFile)
          : null;

      const { snapshots, failures, coverage } = await scrapeAllAnnouncements();

      const freshByOperator = new Map(snapshots.map((s) => [s.operator, s]));
      const failedOperators = new Set(
        coverage.filter((c) => c.status === "FAILED").map((c) => c.operator)
      );

      const mergedSources: AnnouncementsSnapshotFile["sources"] = [];
      const carried: string[] = [];

      const operators = new Set<string>([
        ...(previous?.sources ?? []).map((s) => s.operator),
        ...snapshots.map((s) => s.operator),
      ]);

      for (const operator of operators) {
        const fresh = freshByOperator.get(operator);
        if (fresh) {
          mergedSources.push(fresh);
          continue;
        }
        // Bu turda taranamadı/başarısız: önceki doğrulanmış kayıt korunur.
        const old = previous?.sources.find((s) => s.operator === operator);
        if (old && failedOperators.has(operator)) {
          mergedSources.push(old);
          carried.push(operator);
        }
      }

      const payload: AnnouncementsSnapshotFile = {
        generatedAt: new Date().toISOString(),
        failures,
        // Kapsam raporu bu turun GERÇEĞİNİ söyler (taşınan kaynak başarısız
        // görünmeye devam eder; "taranmış" diye işaretlenmez).
        coverage,
        sources: mergedSources,
      };

      writeFileSync(outPath, JSON.stringify(payload, null, 2) + "\n", "utf-8");

      if (carried.length > 0) {
        console.log(`Korunan (bu turda alınamadı): ${carried.join(", ")}`);
      }
    },
    180_000
  );
});

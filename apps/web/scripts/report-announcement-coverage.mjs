/**
 * DUYURU KAYNAK DURUMU RAPORU
 *
 * Gecelik senkron sonrası `announcements.json` içindeki firma bazlı tarama
 * sonucunu okur ve GitHub Actions adım özetine yazar.
 *
 * NEDEN GEREKLİ (gerçek olay, 29.11.2026): Şehir Hatları iptal sayfası
 * sunucularımızdan aylarca HTTP 403 döndü. Üretici betik "kısmi başarı" ile
 * yeşil kaldığı için bu durum iş akışı özetinde HİÇ görünmedi; eksiklik ancak
 * kullanıcı "iptal seferleri göremiyorum" dediğinde fark edildi. Bu betik her
 * gece firma bazlı durumu görünür kılar ve başarısız kaynak için uyarı
 * açıklaması (`::warning::`) üretir.
 *
 * Engel bizden kaynaklanmıyorsa (kaynak tarafı IP/WAF kuralı) iş akışı
 * KIRMIZIYA çevrilmez: kalıcı kırmızı, gerçek regresyonları gizler. Bunun
 * yerine uyarı + özet tablosu kullanılır. Veri uydurulmaz; eksik olan
 * "doğrulanamadı" olarak raporlanır.
 *
 * Çıkış kodu: dosya okunamazsa 1, aksi halde 0 (rapor amaçlıdır).
 */
import { readFileSync, existsSync, appendFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(__dirname, "..");
const SNAPSHOT = path.join(WEB_ROOT, "src/lib/agents/data-snapshots/announcements.json");

/** Ham hata metni: "Kaynak alınamadı — direct: HTTP 403: ... | allorigins: timeout" */
function shortReason(error) {
  const raw = String(error ?? "").replace(/\s+/g, " ").trim();
  if (!raw) return "neden bildirilmedi";
  const http = raw.match(/HTTP\s*(\d{3})/);
  if (http) return `HTTP ${http[1]}`;
  if (/abort|timeout/i.test(raw)) return "zaman aşımı";
  return raw.slice(0, 80);
}

function readSnapshot() {
  if (!existsSync(SNAPSHOT)) return null;
  try {
    return JSON.parse(readFileSync(SNAPSHOT, "utf8"));
  } catch {
    return null;
  }
}

const snapshot = readSnapshot();
if (!snapshot) {
  console.error(`::error::Duyuru snapshot okunamadı: ${SNAPSHOT}`);
  process.exit(1);
}

const coverage = Array.isArray(snapshot.coverage) ? snapshot.coverage : [];
const failed = coverage.filter((c) => c.status === "FAILED");
const scanned = coverage.filter((c) => c.status === "SCANNED");
const noSource = coverage.filter((c) => c.status === "NO_SOURCE");

console.log(`generatedAt=${snapshot.generatedAt ?? "bilinmiyor"}`);
console.log(`taranan=${scanned.length} basarisiz=${failed.length} kaynaksiz=${noSource.length}`);

for (const item of coverage) {
  const detail =
    item.status === "FAILED"
      ? ` — ${shortReason(item.error)}`
      : ` — ${item.announcementCount ?? 0} duyuru`;
  console.log(`${item.status.padEnd(9)} ${item.operator}${detail}`);
}

for (const item of failed) {
  // Uyarı, iş akışını kırmızıya çevirmeden GitHub arayüzünde görünür olur.
  console.log(
    `::warning::${item.operator} iptal kaynağı doğrulanamadı (${shortReason(item.error)}). ` +
      "Bu firmanın iptal bilgisi eksik olabilir; arayüzde 'doğrulanamadı' olarak gösterilir."
  );
}

const summaryPath = process.env.GITHUB_STEP_SUMMARY;
if (summaryPath) {
  const lines = [
    "",
    "### Duyuru kaynakları",
    "",
    "| Firma | Durum | Duyuru | Not |",
    "| --- | --- | --- | --- |",
    ...coverage.map((item) => {
      const note =
        item.status === "FAILED"
          ? shortReason(item.error)
          : item.status === "NO_SOURCE"
            ? "resmî duyuru kaynağı yok"
            : "canlı tarandı";
      return `| ${item.operator} | ${item.status} | ${item.announcementCount ?? "—"} | ${note} |`;
    }),
    "",
  ];
  appendFileSync(summaryPath, lines.join("\n") + "\n", "utf8");
}

process.exit(0);

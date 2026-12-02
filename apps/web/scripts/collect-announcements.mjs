/**
 * YEREL DUYURU TOPLAYICI
 *
 * NEDEN AYRI BETİK: `sehirhatlari.istanbul` Cloudflare bot doğrulaması
 * uyguluyor. Veri merkezi IP'lerinden (Vercel, GitHub Actions, jina/allorigins/
 * codetabs gibi okuyucu servisleri) sayfa HTML yerine "Just a moment..."
 * doğrulama ekranı dönüyor; doğrulamayı aşmaya çalışmak yasak (kök AGENTS.md).
 * Ama ev/ofis ağınızdaki normal bir tarayıcı gibi istek atıldığında sayfa
 * sorunsuz geliyor. Bu yüzden resmî duyurular TÜRKİYE'deki bir ağdan toplanır
 * ve depoya yazılır.
 *
 * Kullanım:
 *   npm run collect:announcements           → çek + raporla
 *   npm run collect:announcements -- --push → çek + raporla + commit/push
 *
 * Üretim kodu yeniden kullanılır: aynı parser'lar (`scrapeAllAnnouncements`),
 * aynı tarih doğrulaması, aynı birleştirme kuralları. Bu betik veri UYDURMAZ;
 * yalnızca resmî sayfalar geldiği gibi ayrıştırılır.
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(WEB_ROOT, "../..");
const PUSH = process.argv.includes("--push");

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? WEB_ROOT,
    stdio: "inherit",
    shell: process.platform === "win32",
    env: { ...process.env, ...(options.env ?? {}) },
  });
  if (result.status !== 0) {
    const detail = result.error ? ` (${result.error.message})` : "";
    throw new Error(`Komut başarısız: ${command} ${args.join(" ")}${detail}`);
  }
}

/**
 * KURUMSAL TLS: bazı ağlarda (şirket/okul proxy'si) Node'un gömülü kök
 * sertifikaları yetmez ve `fetch failed` alınır. `--use-system-ca` doğrulamayı
 * GEVŞETMEZ; yalnız işletim sisteminin güven deposunu da dikkate alır
 * (TLS doğrulaması açık kalır). Desteklenmiyorsa sessizce atlanır.
 */
function nodeOptionsWithSystemCa() {
  const probe = spawnSync(process.execPath, ["--use-system-ca", "-e", "0"], {
    stdio: "ignore",
  });
  const base = process.env.NODE_OPTIONS ?? "";
  if (probe.status !== 0) return base;
  return `${base} --use-system-ca`.trim();
}

const ROOT_ENV = { NODE_OPTIONS: nodeOptionsWithSystemCa() };

console.log("→ Resmî duyuru kaynakları canlı çekiliyor...");
run("npx", [
  "vitest",
  "run",
  "src/lib/agents/__tests__/generate-announcements.test.ts",
], { env: { ...ROOT_ENV, GENERATE_ANNOUNCEMENTS: "1" } });

console.log("\n→ Tarama kapsamı:");
run("node", ["scripts/report-announcement-coverage.mjs"], { env: ROOT_ENV });

if (!PUSH) {
  console.log(
    "\nToplama tamam. Depoya işlemek için:  npm run collect:announcements -- --push"
  );
  process.exit(0);
}

console.log("\n→ Değişiklik var mı?");
const status = spawnSync(
  "git",
  [
    "status",
    "--porcelain",
    "--",
    "apps/web/src/lib/agents/data-snapshots/announcements.json",
  ],
  { cwd: REPO_ROOT, encoding: "utf8", shell: process.platform === "win32" }
);

if (!status.stdout.trim()) {
  console.log("Değişiklik yok — commit atlandı.");
  process.exit(0);
}

run("git", ["add", "apps/web/src/lib/agents/data-snapshots/announcements.json"], {
  cwd: REPO_ROOT,
});
run(
  "git",
  [
    "commit",
    "-m",
    "chore(duyuru): yerel toplayici ile resmi duyurular guncellendi",
  ],
  { cwd: REPO_ROOT }
);

console.log("\n→ Push ediliyor...");
const push = spawnSync("git", ["push", "origin", "HEAD:main"], {
  cwd: REPO_ROOT,
  stdio: "inherit",
  shell: process.platform === "win32",
});
if (push.status !== 0) {
  console.error(
    "Push başarısız. Uzak dal ilerlemiş olabilir: `git pull --rebase` sonrası tekrar deneyin."
  );
  process.exit(1);
}
console.log("\n✓ Duyurular depoya işlendi ve push edildi.");

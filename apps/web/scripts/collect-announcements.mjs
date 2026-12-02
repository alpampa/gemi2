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
import { readFileSync } from "node:fs";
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
 * Git çağrıları `shell: false` ile çalışır.
 *
 * NEDEN: Windows'ta `shell: true` argümanları tırnaklamadan `cmd.exe`'ye
 * geçirir; `chore(duyuru): ...` gibi parantezli commit mesajı cmd sözdizimi
 * hatası verir ve commit sessizce düşer. Argümanları doğrudan git.exe'ye
 * vermek komut enjeksiyonunu da kapatır.
 */
function runGit(args, options = {}) {
  const result = spawnSync("git", args, {
    cwd: options.cwd ?? REPO_ROOT,
    stdio: "inherit",
    shell: false,
  });
  if (result.status !== 0) {
    const detail = result.error ? ` (${result.error.message})` : "";
    throw new Error(`git ${args.join(" ")} başarısız${detail}`);
  }
}

function gitCapture(args) {
  return spawnSync("git", args, {
    cwd: REPO_ROOT,
    encoding: "utf8",
    shell: false,
  });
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
const status = gitCapture([
  "status",
  "--porcelain",
  "--",
  "apps/web/src/lib/agents/data-snapshots/announcements.json",
]);

if (!status.stdout.trim()) {
  console.log("Değişiklik yok — commit atlandı.");
  process.exit(0);
}

const SNAPSHOT_REL = "apps/web/src/lib/agents/data-snapshots/announcements.json";

/**
 * HEARTBEAT SEYRELTME (neden var):
 *
 * Üretici her turda `generatedAt`/`fetchedAt` damgalarını yeniler; 15 dakikada
 * bir çalıştırıldığında bu, günde ~96 commit ve ~96 Vercel deploy demektir
 * (Hobby planının günlük dağıtım sınırına dayanır). Oysa içerik değişmediyse
 * yeni damga tek başına yayına değer katmaz.
 *
 * KURAL:
 *  - İçerik (duyurular + kapsam durumu) DEĞİŞTİYSE → her zaman commit.
 *  - Yalnız damga değiştiyse → son commit 45 dakikadan yeniyse atla,
 *    değilse "canlıyım" damgası için yine de commit et.
 *
 * Neden 45 dk: üretim, yerel doğrulamayı son 120 dakika içinde alınmışsa
 * geçerli sayar (`STORED_VERIFICATION_MAX_AGE_MS`). 45 dk heartbeat + 15 dk
 * tur aralığı + ~2 dk deploy, 120 dk sınırının güvenli içinde kalır.
 */
function canonicalContent(snapshot) {
  const clone = JSON.parse(JSON.stringify(snapshot));
  delete clone.generatedAt;
  for (const source of clone.sources ?? []) delete source.fetchedAt;
  for (const item of clone.coverage ?? []) {
    // Turdan tura değişen operasyonel telemetri "içerik değişikliği" değildir:
    // yalnız gecikme/vekil yolu değişti diye commit atılmaz. Durum (SCANNED/
    // FAILED) ve duyuru sayısı içerikte kalır; gerçek değişiklik yakalanır.
    delete item.checkedAt;
    delete item.latencyMs;
    delete item.via;
    delete item.error;
  }
  return JSON.stringify(clone);
}

function readJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

const HEARTBEAT_INTERVAL_MS = 45 * 60 * 1000;
const previousShow = gitCapture(["show", `HEAD:${SNAPSHOT_REL}`]);
const previousSnapshot = previousShow.status === 0 ? readJson(previousShow.stdout) : null;
const nextSnapshot = readJson(
  readFileSync(path.join(REPO_ROOT, SNAPSHOT_REL), "utf8")
);

const contentChanged =
  !previousSnapshot ||
  !nextSnapshot ||
  canonicalContent(previousSnapshot) !== canonicalContent(nextSnapshot);

if (!contentChanged) {
  const previousAgeMs = Date.now() - Date.parse(previousSnapshot.generatedAt ?? "");
  if (Number.isFinite(previousAgeMs) && previousAgeMs < HEARTBEAT_INTERVAL_MS) {
    runGit(["checkout", "--", SNAPSHOT_REL]);
    console.log(
      "İçerik değişmedi ve son damga 45 dakikadan yeni — heartbeat commit atlandı."
    );
    process.exit(0);
  }
  console.log("İçerik değişmedi ama damga eski — heartbeat commit ediliyor.");
} else {
  console.log("İçerik değişti — commit ediliyor.");
}

runGit(["add", SNAPSHOT_REL]);
runGit([
  "commit",
  "-m",
  "chore(duyuru): yerel toplayici ile resmi duyurular guncellendi",
]);

console.log("\n→ Push ediliyor...");
const push = spawnSync("git", ["push", "origin", "HEAD:main"], {
  cwd: REPO_ROOT,
  stdio: "inherit",
  shell: false,
});
if (push.status !== 0) {
  console.error(
    "Push başarısız. Uzak dal ilerlemiş olabilir: `git pull --rebase` sonrası tekrar deneyin."
  );
  process.exit(1);
}
console.log("\n✓ Duyurular depoya işlendi ve push edildi.");

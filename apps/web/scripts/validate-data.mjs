/**
 * VERİ DOĞRULAMA KAPISI (`npm run validate:data`).
 *
 * AGENTS.md kuralı: kaynağı doğrulanamayan yolcu verisi yayına çıkamaz.
 * Bu betik:
 *  1. Yapısal doğrulama: zorunlu alanlar + HH:mm biçimleri + origin≠destination.
 *  2. Provens (kaynak) doğrulaması: canlı snapshot dosyaları (Dentur, Mavi Marmara,
 *     Turyol, Duyurular) geçerli `generatedAt` damgası ve 0 failure taşımalıdır.
 *  3. Zaman mantığı: varış kalkıştan önce olamaz; durak saatleri geriye gidemez.
 *
 * Çıkış kodu: yapısal hata veya snapshot damgası eksikse 1, aksi halde 0.
 */
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(__dirname, "..");
const DATA_DIR = path.join(WEB_ROOT, "src/lib/data");
const SNAP_DIR = path.join(WEB_ROOT, "src/lib/agents/data-snapshots");

const HHMM = /^\d{2}:\d{2}$/;
const errors = [];
const warnings = [];

function readJson(rel) {
  if (!existsSync(rel)) {
    errors.push(`Dosya bulunamadı: ${rel}`);
    return null;
  }
  try {
    return JSON.parse(readFileSync(rel, "utf8"));
  } catch (e) {
    errors.push(`JSON okunamadı (${rel}): ${e.message}`);
    return null;
  }
}

function isIsoDate(val) {
  return typeof val === "string" && Number.isFinite(Date.parse(val));
}

function checkTripLike(rec, where, fallbackProv) {
  if (!rec || typeof rec !== "object") {
    errors.push(`${where}: kayıt nesne değil`);
    return;
  }
  if (!rec.id) errors.push(`${where}: id eksik`);
  if (!rec.origin) errors.push(`${where}: origin eksik`);
  if (!rec.destination) errors.push(`${where}: destination eksik`);
  if (rec.origin && rec.destination && rec.origin.trim() === rec.destination.trim()) {
    errors.push(`${where}: origin ve destination aynı (${rec.origin})`);
  }
  const dep = rec.departureTime ?? rec.time;
  if (dep && !HHMM.test(dep)) errors.push(`${where}: geçersiz kalkış saati "${dep}"`);
  if (rec.arrivalTime && !HHMM.test(rec.arrivalTime)) {
    errors.push(`${where}: geçersiz varış saati "${rec.arrivalTime}"`);
  }
  if (rec.arrivalSource === "official" && !rec.arrivalTime) {
    errors.push(`${where}: arrivalSource=official ama arrivalTime yok`);
  }
  if (dep && HHMM.test(dep) && rec.arrivalTime && HHMM.test(rec.arrivalTime)) {
    const toMin = (v) => {
      const [h, m] = v.split(":").map(Number);
      return h * 60 + m;
    };
    const step = (toMin(rec.arrivalTime) - toMin(dep) + 1440) % 1440;
    if (step === 0 || step > 180) {
      errors.push(
        `${where}: varış (${rec.arrivalTime}) kalkışa (${dep}) göre mantıksız (${step} dk)`,
      );
    }
  }
  if (dep && HHMM.test(dep) && Array.isArray(rec.stops)) {
    const toMin = (v) => {
      const [h, m] = v.split(":").map(Number);
      return h * 60 + m;
    };
    let prev = toMin(dep);
    for (const st of rec.stops) {
      if (!st || !HHMM.test(st.time ?? "")) {
        errors.push(`${where}: durak saati geçersiz (${st?.name ?? "?"})`);
        break;
      }
      const step = (toMin(st.time) - prev + 1440) % 1440;
      if (step === 0 || step >= 720) {
        const hh = String(Math.floor(prev / 60)).padStart(2, "0");
        const mm = String(prev % 60).padStart(2, "0");
        errors.push(
          `${where}: durak sırası bozuk (${st.name} ${st.time}, önceki ${hh}:${mm})`,
        );
        break;
      }
      prev = toMin(st.time);
    }
  }
  if (rec.publicationStatus === "QUARANTINED") {
    if (!rec.quarantineReason) errors.push(`${where}: karantina gerekçesi eksik`);
    return;
  }
  const sourceUrl = rec.sourceUrl || fallbackProv?.sourceUrl;
  const verifiedAt = rec.verifiedAt || rec.sourceVerifiedAt || fallbackProv?.verifiedAt;
  if (!sourceUrl || !URL.canParse(sourceUrl) || new URL(sourceUrl).protocol !== "https:") {
    errors.push(`${where}: geçerli HTTPS sourceUrl eksik`);
  }
  if (!isIsoDate(verifiedAt) || !/T.*(Z|[+-]\d{2}:\d{2})$/.test(verifiedAt) || Date.parse(verifiedAt) > Date.now()) {
    errors.push(`${where}: doğrulama zamanı eksik, geçersiz veya gelecekte`);
  }
}

// ---------- 1. Dentur ----------
const dentur = readJson(path.join(DATA_DIR, "dentur-schedules.json"));
if (dentur) {
  if (!isIsoDate(dentur.generatedAt)) {
    errors.push("dentur-schedules.json: geçerli snapshot generatedAt eksik");
  }
  if (Array.isArray(dentur.failures) && dentur.failures.length > 0) {
    errors.push(`dentur-schedules.json: ${dentur.failures.length} çekim hatası içeriyor`);
  }
  const denturProv = dentur.generatedAt ? { verifiedAt: dentur.generatedAt } : null;
  const lines = dentur.lines ?? [];
  if (lines.length === 0) errors.push("dentur-schedules.json: 0 kayıt");
  lines.forEach((l, i) => checkTripLike({ id: `dentur-${i}`, ...l }, `dentur[${i}]`, denturProv));
  console.log(`• dentur-schedules.json: ${lines.length} hat doğrulandı (generatedAt: ${dentur.generatedAt ?? "YOK"})`);
}

// ---------- 2. Mavi Marmara ----------
const mm = readJson(path.join(DATA_DIR, "mavi-marmara-schedules.json"));
if (mm) {
  if (!isIsoDate(mm.generatedAt)) {
    errors.push("mavi-marmara-schedules.json: geçerli snapshot generatedAt eksik");
  }
  if (Array.isArray(mm.failures) && mm.failures.length > 0) {
    errors.push(`mavi-marmara-schedules.json: ${mm.failures.length} çekim hatası içeriyor`);
  }
  const routes = mm.routes ?? [];
  if (routes.length === 0) errors.push("mavi-marmara-schedules.json: 0 hat");
  let rowTotal = 0;
  routes.forEach((r, i) => {
    if (!r.origin || !r.destination || !r.sourceUrl) {
      errors.push(`mavi-marmara.routes[${i}]: origin/destination/sourceUrl eksik`);
    }
    for (const row of r.rows ?? []) {
      if (!HHMM.test(row.time ?? "")) {
        errors.push(`mavi-marmara.routes[${i}]: geçersiz saat "${row.time}"`);
      }
      rowTotal++;
    }
  });
  console.log(`• mavi-marmara-schedules.json: ${routes.length} hat / ${rowTotal} satır doğrulandı (generatedAt: ${mm.generatedAt ?? "YOK"})`);
}

// ---------- 3. Turyol ----------
const turyol = readJson(path.join(DATA_DIR, "turyol-scraped.json"));
if (turyol) {
  if (!isIsoDate(turyol.generatedAt)) {
    errors.push("turyol-scraped.json: geçerli snapshot generatedAt eksik");
  }
  if (!turyol.sourceUrl) {
    errors.push("turyol-scraped.json: sourceUrl eksik");
  }
  if (Array.isArray(turyol.failures) && turyol.failures.length > 0) {
    errors.push(`turyol-scraped.json: ${turyol.failures.length} çekim hatası içeriyor`);
  }
  const routes = turyol.routes ?? [];
  if (routes.length === 0) errors.push("turyol-scraped.json: 0 hat");
  let timeTotal = 0;
  routes.forEach((r, i) => {
    if (!r.origin || !r.destination) {
      errors.push(`turyol.routes[${i}]: origin/destination eksik`);
    }
    const all = [...(r.weekdayTimes ?? []), ...(r.saturdayTimes ?? []), ...(r.sundayTimes ?? [])];
    for (const t of all) {
      if (!HHMM.test(t)) errors.push(`turyol.routes[${i}]: geçersiz saat "${t}"`);
      timeTotal++;
    }
  });
  console.log(`• turyol-scraped.json: ${routes.length} hat / ${timeTotal} saat doğrulandı (generatedAt: ${turyol.generatedAt ?? "YOK"})`);
}

// ---------- 4. Şehir Hatları (scraped) ----------
const scraped = readJson(path.join(DATA_DIR, "official-scraped-schedules.json"));
if (scraped) {
  const arr = Array.isArray(scraped) ? scraped : scraped.trips ?? scraped.schedules ?? [];
  arr.forEach((t, i) => checkTripLike(t, `scraped[${i}]`));
  console.log(`• official-scraped-schedules.json: ${arr.length} sefer incelendi`);
}

// ---------- 5. Duyuru snapshot'ı ----------
const ann = readJson(path.join(SNAP_DIR, "announcements.json"));
if (ann) {
  if (!isIsoDate(ann.generatedAt)) errors.push("announcements.json: geçerli generatedAt eksik");
  const sources = ann.sources ?? ann.snapshots ?? [];
  if (sources.length === 0) errors.push("announcements.json: 0 kaynak kaydı");
  sources.forEach((s, i) => {
    if (!s.operator) errors.push(`announcements.sources[${i}]: operator eksik`);
    if (!s.sourceUrl) errors.push(`announcements.sources[${i}]: sourceUrl eksik`);
    if (!isIsoDate(s.fetchedAt)) errors.push(`announcements.sources[${i}]: fetchedAt eksik/geçersiz`);
    (s.announcements ?? []).forEach((a, j) => {
      if (!a.id || !a.title) errors.push(`announcements[${i}][${j}]: id/title eksik`);
      if (!a.sourceUrl) warnings.push(`announcements[${i}][${j}]: sourceUrl yok`);
    });
  });
  console.log(
    `• announcements.json: ${sources.length} kaynak doğrulandı (generatedAt: ${ann.generatedAt ?? "YOK"})`,
  );
}

// ---------- Rapor ----------
if (warnings.length) {
  const unique = [...new Set(warnings)];
  console.log(`\nUYARI: ${warnings.length} kayıt-seviyesi provens eksiği (uydurma tarih YAZILMADI).`);
  unique.slice(0, 10).forEach((w) => console.log(`  - ${w}`));
  if (unique.length > 10) console.log(`  ... ve ${unique.length - 10} benzeri`);
}

if (errors.length) {
  console.error(`\nHATA: ${errors.length} yapısal/provens hatası:`);
  errors.slice(0, 20).forEach((e) => console.error(`  ✗ ${e}`));
  if (errors.length > 20) console.error(`  ... ve ${errors.length - 20} ek hata`);
  process.exit(1);
}

console.log("\n✓ validate:data — yapısal ve snapshot-seviyesi doğrulama geçti.");

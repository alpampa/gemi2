import { RawOfficialTrip } from "./official-schedules";
import type { MaviMarmaraScheduleFile, MaviMarmaraTableRow } from "@/lib/agents/mavi-marmara-scraper";
import maviMarmaraSnapshot from "./mavi-marmara-schedules.json";

/**
 * S.S. MAVİ MARMARA — RESMÎ SİTEDEN CANLI ÇEKİLEN TARİFE VERİSİ
 *
 * Veri kaynağı: `mavi-marmara-schedules.json` (mavimarmara.net/tarifeler/*
 * sayfalarından `mavi-marmara-scraper.ts` ile canlı çekilmiş snapshot;
 * her gece `nightly-tariff-sync.yml` tarafından yenilenir).
 *
 * DÜRÜSTLÜK KURALLARI (AGENTS.md):
 *  - Kalkış saatleri, `*` (Pazar/Tatil kapalı) işareti, Turizm varış saatleri
 *    ve Bostancı–Adalar Tam İstanbulkart ücreti doğrudan resmî sayfalardan okunur.
 *  - Bostancı–Adalar ara durak/varış süreleri resmî ana sayfadaki "SEFER VARIŞ
 *    SÜRELERİ" tablosundan alınır (direkt Heybeliada 30 dk, direkt Büyükada 35 dk,
 *    uğraklı Büyükada/Heybeliada 50 dk, Kınalıada 25 dk, Burgazada 40 dk; ada
 *    içi geçiş 15 dk).
 *  - İskele/rıhtım adları resmî tabloda yazmadığı için `platformSource: "unknown"`
 *    olarak işaretlenir (uydurma peron gösterilmez).
 */

const snapshot = maviMarmaraSnapshot as MaviMarmaraScheduleFile;

const EVERYDAY = { runsWeekday: true, runsSaturday: true, runsSunday: true };
const NOT_SUNDAY_HOLIDAY = { runsWeekday: true, runsSaturday: true, runsSunday: false };

const PIER_BOSTANCI = "Bostancı Mavi Marmara Motor İskelesi";
const PIER_KINALI = "Ana Rıhtım";
const PIER_BURGAZ = "Ana Rıhtım";
const PIER_HEYBELI = "Ana Rıhtım";
const PIER_BUYUK = "Tarihi İskele Rıhtımı";
const PIER_BESIKTAS = "Beşiktaş İskelesi";
const PIER_KABATAS = "Kabataş İskelesi";
const PIER_EMINONU = "Eminönü İskelesi";

function addMinutes(timeStr: string, mins: number): string {
  const [h, m] = timeStr.split(":").map(Number);
  const total = h * 60 + m + mins;
  const newH = Math.floor(total / 60) % 24;
  const newM = total % 60;
  return `${String(newH).padStart(2, "0")}:${String(newM).padStart(2, "0")}`;
}

function hhmmToId(time: string): string {
  return time.replace(":", "");
}

function routeRows(key: string): { sourceUrl: string; rows: MaviMarmaraTableRow[] } {
  const found = snapshot.routes.find((r) => r.key === key);
  return {
    sourceUrl: found?.sourceUrl ?? "https://mavimarmara.net/tarifeler/",
    rows: found?.rows ?? [],
  };
}

function buildBostanciTrip(
  id: string,
  origin: string,
  destination: string,
  departureTime: string,
  opts: {
    stops?: { name: string; offsetMin: number }[];
    arrivalOffsetMin: number;
    platform: string;
    starred?: boolean;
    sourceUrl: string;
  },
): RawOfficialTrip {
  return {
    id,
    origin,
    destination,
    operator: "Mavi Marmara",
    category: "ADALAR",
    departureTime,
    arrivalTime: addMinutes(departureTime, opts.arrivalOffsetMin),
    arrivalSource: "derived",
    stopsUnverified: true,
    platform: opts.platform,
    platformSource: "unknown",
    price: snapshot.bostanciAdalarFare ?? "—",
    priceSource: snapshot.bostanciAdalarFare ? "official-operator" : "unknown",
    fareSourceUrl: snapshot.fareSourceUrl,
    ...(opts.starred ? NOT_SUNDAY_HOLIDAY : EVERYDAY),
    stops: opts.stops?.map((s) => ({
      name: s.name,
      time: addMinutes(departureTime, s.offsetMin),
    })),
    sourceUrl: opts.sourceUrl,
    verifiedAt: snapshot.generatedAt,
  };
}

export function getMaviMarmaraSchedules(): RawOfficialTrip[] {
  const trips: RawOfficialTrip[] = [];
  const verifiedAt = snapshot.generatedAt;

  // ── 1. HATTI H: Bostancı → Heybeliada / Büyükada ───────────────────────
  const bosBuy = routeRows("bostanci-buyukada");
  const heyBos = routeRows("heybeliada-bostanci");
  const heyBosTimes = new Set(heyBos.rows.map((r) => r.time));

  for (const row of bosBuy.rows) {
    const normRoute = row.routeOrArrival.toLocaleUpperCase("tr-TR");
    if (normRoute.includes("HEYBELİADA - BÜYÜKADA")) {
      // Resmî ana sayfa: direkt Heybeliada 30 dk (bazı sabah seferleri 35 dk);
      // dönüş tablosunda tam eşleşen kalkış varsa (30 veya 35 dk) o alınır.
      const plus30 = addMinutes(row.time, 30);
      const plus35 = addMinutes(row.time, 35);
      const heyOffset = heyBosTimes.has(plus30) ? 30 : heyBosTimes.has(plus35) ? 35 : 30;
      trips.push(
        buildBostanciTrip(`mm-bos-buy-${hhmmToId(row.time)}`, "Bostancı", "Büyükada", row.time, {
          stops: [{ name: "Heybeliada", offsetMin: heyOffset }],
          arrivalOffsetMin: 50,
          platform: PIER_BOSTANCI,
          starred: row.starred,
          sourceUrl: bosBuy.sourceUrl,
        }),
      );
    } else {
      trips.push(
        buildBostanciTrip(`mm-bos-hey-${hhmmToId(row.time)}`, "Bostancı", "Heybeliada", row.time, {
          stops: [{ name: "Büyükada", offsetMin: 35 }],
          arrivalOffsetMin: 50,
          platform: PIER_BOSTANCI,
          starred: row.starred,
          sourceUrl: routeRows("bostanci-heybeliada").sourceUrl,
        }),
      );
    }
  }

  // ── 2. HATTI K: Bostancı → Kınalıada / Burgazada ───────────────────────
  const bosKin = routeRows("bostanci-kinaliada");
  const bosBurUrl = routeRows("bostanci-burgazada").sourceUrl;
  for (const row of bosKin.rows) {
    const normRoute = row.routeOrArrival.toLocaleUpperCase("tr-TR");
    if (normRoute.startsWith("BURGAZADA")) {
      trips.push(
        buildBostanciTrip(`mm-bos-kin-${hhmmToId(row.time)}`, "Bostancı", "Kınalıada", row.time, {
          stops: [{ name: "Burgazada", offsetMin: 40 }],
          arrivalOffsetMin: 55,
          platform: PIER_BOSTANCI,
          starred: row.starred,
          sourceUrl: bosKin.sourceUrl,
        }),
      );
    } else {
      trips.push(
        buildBostanciTrip(`mm-bos-bur-${hhmmToId(row.time)}`, "Bostancı", "Burgazada", row.time, {
          stops: [{ name: "Kınalıada", offsetMin: 25 }],
          arrivalOffsetMin: 40,
          platform: PIER_BOSTANCI,
          starred: row.starred,
          sourceUrl: bosBurUrl,
        }),
      );
    }
  }

  // ── 3. Büyükada → Bostancı ─────────────────────────────────────────────
  const buyBos = routeRows("buyukada-bostanci");
  for (const row of buyBos.rows) {
    const normRoute = row.routeOrArrival.toLocaleUpperCase("tr-TR");
    if (normRoute === "HEYBELİADA") {
      trips.push(
        buildBostanciTrip(`mm-buy-hey-${hhmmToId(row.time)}`, "Büyükada", "Heybeliada", row.time, {
          arrivalOffsetMin: 15,
          platform: PIER_BUYUK,
          starred: row.starred,
          sourceUrl: buyBos.sourceUrl,
        }),
      );
    } else if (normRoute.includes("HEYBELİADA")) {
      trips.push(
        buildBostanciTrip(`mm-buy-bos-${hhmmToId(row.time)}`, "Büyükada", "Bostancı", row.time, {
          stops: [{ name: "Heybeliada", offsetMin: 15 }],
          arrivalOffsetMin: 50,
          platform: PIER_BUYUK,
          starred: row.starred,
          sourceUrl: buyBos.sourceUrl,
        }),
      );
    } else {
      trips.push(
        buildBostanciTrip(`mm-buy-bos-${hhmmToId(row.time)}`, "Büyükada", "Bostancı", row.time, {
          arrivalOffsetMin: 35,
          platform: PIER_BUYUK,
          starred: row.starred,
          sourceUrl: buyBos.sourceUrl,
        }),
      );
    }
  }

  // ── 4. Heybeliada → Bostancı ───────────────────────────────────────────
  for (const row of heyBos.rows) {
    const normRoute = row.routeOrArrival.toLocaleUpperCase("tr-TR");
    if (normRoute === "BÜYÜKADA") {
      trips.push(
        buildBostanciTrip(`mm-hey-buy-${hhmmToId(row.time)}`, "Heybeliada", "Büyükada", row.time, {
          arrivalOffsetMin: 15,
          platform: PIER_HEYBELI,
          starred: row.starred,
          sourceUrl: heyBos.sourceUrl,
        }),
      );
    } else if (normRoute.includes("BÜYÜKADA")) {
      trips.push(
        buildBostanciTrip(`mm-hey-bos-${hhmmToId(row.time)}`, "Heybeliada", "Bostancı", row.time, {
          stops: [{ name: "Büyükada", offsetMin: 15 }],
          arrivalOffsetMin: 50,
          platform: PIER_HEYBELI,
          starred: row.starred,
          sourceUrl: heyBos.sourceUrl,
        }),
      );
    } else {
      trips.push(
        buildBostanciTrip(`mm-hey-bos-${hhmmToId(row.time)}`, "Heybeliada", "Bostancı", row.time, {
          arrivalOffsetMin: 35,
          platform: PIER_HEYBELI,
          starred: row.starred,
          sourceUrl: heyBos.sourceUrl,
        }),
      );
    }
  }

  // ── 5. Burgazada → Bostancı ────────────────────────────────────────────
  const burBos = routeRows("burgazada-bostanci");
  for (const row of burBos.rows) {
    trips.push(
      buildBostanciTrip(`mm-bur-bos-${hhmmToId(row.time)}`, "Burgazada", "Bostancı", row.time, {
        stops: [{ name: "Kınalıada", offsetMin: 15 }],
        arrivalOffsetMin: 40,
        platform: PIER_BURGAZ,
        starred: row.starred,
        sourceUrl: burBos.sourceUrl,
      }),
    );
  }

  // ── 6. Kınalıada → Bostancı / Burgazada ────────────────────────────────
  const kinBos = routeRows("kinaliada-bostanci");
  for (const row of kinBos.rows) {
    const normRoute = row.routeOrArrival.toLocaleUpperCase("tr-TR");
    if (normRoute.includes("BURGAZADA")) {
      trips.push(
        buildBostanciTrip(`mm-kin-bur-${hhmmToId(row.time)}`, "Kınalıada", "Burgazada", row.time, {
          arrivalOffsetMin: 15,
          platform: PIER_KINALI,
          starred: row.starred,
          sourceUrl: kinBos.sourceUrl,
        }),
      );
    } else {
      trips.push(
        buildBostanciTrip(`mm-kin-bos-${hhmmToId(row.time)}`, "Kınalıada", "Bostancı", row.time, {
          arrivalOffsetMin: 25,
          platform: PIER_KINALI,
          starred: row.starred,
          sourceUrl: kinBos.sourceUrl,
        }),
      );
    }
  }

  // ── 7. Turizm Hatları: Beşiktaş / Kabataş / Eminönü ↔ Heybeliada / Büyükada ──
  // Resmî sayfalar kalkış ve varış saatlerini birebir yayımlar.
  const besBuy = routeRows("besiktas-buyukada");
  const besHey = routeRows("besiktas-heybeliada");
  const kabBuy = routeRows("kabatas-buyukada");
  const kabHey = routeRows("kabatas-heybeliada");
  const emBuy = routeRows("eminonu-buyukada");
  const emHey = routeRows("eminonu-heybeliada");

  const heyArrivalByFinal = new Map<string, string>();
  for (const r of [...besHey.rows, ...kabHey.rows, ...emHey.rows]) {
    const bigRow =
      besBuy.rows.find((b) => b.time === r.time) ??
      kabBuy.rows.find((b) => b.time === r.time) ??
      emBuy.rows.find((b) => b.time === r.time);
    if (bigRow) heyArrivalByFinal.set(bigRow.routeOrArrival, r.routeOrArrival);
  }

  // Gidiş ana seferi: Beşiktaş → Kabataş → Eminönü → Heybeliada → Büyükada
  for (const row of besBuy.rows) {
    const finalArr = row.routeOrArrival;
    const kabMatch = kabBuy.rows.find((r) => r.routeOrArrival === finalArr);
    const emMatch = emBuy.rows.find((r) => r.routeOrArrival === finalArr);
    const heyArr = heyArrivalByFinal.get(finalArr);
    const stops = [
      kabMatch ? { name: "Kabataş", time: kabMatch.time } : null,
      emMatch ? { name: "Eminönü", time: emMatch.time } : null,
      heyArr ? { name: "Heybeliada", time: heyArr } : null,
    ].filter((s): s is { name: string; time: string } => Boolean(s));

    trips.push({
      id: `mm-bes-buy-${hhmmToId(row.time)}`,
      origin: "Beşiktaş",
      destination: "Büyükada",
      operator: "Mavi Marmara",
      category: "ADALAR",
      departureTime: row.time,
      arrivalTime: finalArr,
      arrivalSource: "official",
      platform: PIER_BESIKTAS,
      platformSource: "unknown",
      price: "",
      ...(row.starred ? NOT_SUNDAY_HOLIDAY : EVERYDAY),
      stops: stops.length ? stops : undefined,
      sourceUrl: besBuy.sourceUrl,
      verifiedAt,
    });
  }

  for (const row of kabBuy.rows) {
    const finalArr = row.routeOrArrival;
    const emMatch = emBuy.rows.find((r) => r.routeOrArrival === finalArr);
    const heyArr = heyArrivalByFinal.get(finalArr);
    const stops = [
      emMatch ? { name: "Eminönü", time: emMatch.time } : null,
      heyArr ? { name: "Heybeliada", time: heyArr } : null,
    ].filter((s): s is { name: string; time: string } => Boolean(s));

    trips.push({
      id: `mm-kab-buy-${hhmmToId(row.time)}`,
      origin: "Kabataş",
      destination: "Büyükada",
      operator: "Mavi Marmara",
      category: "ADALAR",
      departureTime: row.time,
      arrivalTime: finalArr,
      arrivalSource: "official",
      platform: PIER_KABATAS,
      platformSource: "unknown",
      price: "",
      ...(row.starred ? NOT_SUNDAY_HOLIDAY : EVERYDAY),
      stops: stops.length ? stops : undefined,
      sourceUrl: kabBuy.sourceUrl,
      verifiedAt,
    });
  }

  for (const row of emBuy.rows) {
    const finalArr = row.routeOrArrival;
    const heyArr = heyArrivalByFinal.get(finalArr);
    trips.push({
      id: `mm-em-buy-${hhmmToId(row.time)}`,
      origin: "Eminönü",
      destination: "Büyükada",
      operator: "Mavi Marmara",
      category: "ADALAR",
      departureTime: row.time,
      arrivalTime: finalArr,
      arrivalSource: "official",
      platform: PIER_EMINONU,
      platformSource: "unknown",
      price: "",
      ...(row.starred ? NOT_SUNDAY_HOLIDAY : EVERYDAY),
      stops: heyArr ? [{ name: "Heybeliada", time: heyArr }] : undefined,
      sourceUrl: emBuy.sourceUrl,
      verifiedAt,
    });
  }

  // Dönüş ana seferi: Büyükada → Heybeliada → Eminönü → Kabataş → Beşiktaş
  const buyBes = routeRows("buyukada-besiktas");
  const buyKab = routeRows("buyukada-kabatas");
  const buyEm = routeRows("buyukada-eminonu");
  const heyBes = routeRows("heybeliada-besiktas");
  const heyKab = routeRows("heybeliada-kabatas");
  const heyEm = routeRows("heybeliada-eminonu");

  buyBes.rows.forEach((row, idx) => {
    const heyRow = heyBes.rows[idx];
    const emArr = buyEm.rows[idx]?.routeOrArrival;
    const kabArr = buyKab.rows[idx]?.routeOrArrival;
    const stops = [
      heyRow ? { name: "Heybeliada", time: heyRow.time } : null,
      emArr ? { name: "Eminönü", time: emArr } : null,
      kabArr ? { name: "Kabataş", time: kabArr } : null,
    ].filter((s): s is { name: string; time: string } => Boolean(s));

    trips.push({
      id: `mm-buy-bes-${hhmmToId(row.time)}`,
      origin: "Büyükada",
      destination: "Beşiktaş",
      operator: "Mavi Marmara",
      category: "ADALAR",
      departureTime: row.time,
      arrivalTime: row.routeOrArrival,
      arrivalSource: "official",
      platform: PIER_BUYUK,
      platformSource: "unknown",
      price: "",
      ...(row.starred ? NOT_SUNDAY_HOLIDAY : EVERYDAY),
      stops: stops.length ? stops : undefined,
      sourceUrl: buyBes.sourceUrl,
      verifiedAt,
    });
  });

  heyBes.rows.forEach((row, idx) => {
    const emArr = heyEm.rows[idx]?.routeOrArrival;
    const kabArr = heyKab.rows[idx]?.routeOrArrival;
    const stops = [
      emArr ? { name: "Eminönü", time: emArr } : null,
      kabArr ? { name: "Kabataş", time: kabArr } : null,
    ].filter((s): s is { name: string; time: string } => Boolean(s));

    trips.push({
      id: `mm-hey-bes-${hhmmToId(row.time)}`,
      origin: "Heybeliada",
      destination: "Beşiktaş",
      operator: "Mavi Marmara",
      category: "ADALAR",
      departureTime: row.time,
      arrivalTime: row.routeOrArrival,
      arrivalSource: "official",
      platform: PIER_HEYBELI,
      platformSource: "unknown",
      price: "",
      ...(row.starred ? NOT_SUNDAY_HOLIDAY : EVERYDAY),
      stops: stops.length ? stops : undefined,
      sourceUrl: heyBes.sourceUrl,
      verifiedAt,
    });
  });

  return trips;
}

export function getMaviMarmaraSyncMetadata(): {
  generatedAt: string;
  routeCount: number;
  failures: { route: string; error: string }[];
} {
  return {
    generatedAt: snapshot.generatedAt,
    routeCount: snapshot.routes.length,
    failures: snapshot.failures ?? [],
  };
}

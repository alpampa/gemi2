import { RawOfficialTrip, RawStop } from "./official-schedules";
import type { TuryolScheduleFile } from "@/lib/agents/turyol-scraper";
import rawTuryolData from "./turyol-scraped.json";

/**
 * TURYOL — RESMÎ SİTEDEN CANLI ÇEKİLEN TARİFE YÜKLEYİCİSİ
 *
 * Veri kaynağı: `turyol-scraped.json` (POST turyol.com/Home/Tarifeler üzerinden
 * `turyol-scraper.ts` ile canlı çekilen 3 sütunlu resmi tablo + ücret; her gece
 * `nightly-tariff-sync.yml` tarafından yenilenir).
 *
 * DÜRÜSTLÜK KURALLARI (AGENTS.md):
 *  - Gün kapsamı (`runsWeekday`, `runsSaturday`, `runsSunday`) doğrudan tablodaki
 *    HAFTAİÇİ / CUMARTESİ / PAZAR sütunlarından alınır; tahmin yapılmaz.
 *  - Turyol resmî tablosu varış saati yayımlamadığı için `arrivalTime` BOŞ
 *    bırakılır; tahmini varış yalnızca `derivedArrivalTime` (`arrivalSource: "derived"`)
 *    olarak taşınır.
 */

const snapshot = rawTuryolData as TuryolScheduleFile;

function addMinutes(timeStr: string, mins: number): string {
  const [h, m] = timeStr.split(":").map(Number);
  const total = h * 60 + m + mins;
  const newH = Math.floor(total / 60) % 24;
  const newM = total % 60;
  return `${String(newH).padStart(2, "0")}:${String(newM).padStart(2, "0")}`;
}

function estimateLegMinutes(category: "BOGAZ" | "ADALAR", destination: string): number {
  if (category === "ADALAR") {
    if (destination === "Kınalıada") return 40;
    if (destination === "Heybeliada") return 55;
    if (destination === "Kadıköy") return 60;
    if (destination === "Büyükada") return 70;
    return 75; // Eminönü (Kadıköy durağının ötesi)
  }
  if (destination === "Eminönü" || destination === "Üsküdar") return 15;
  if (destination === "Karaköy") return 20;
  return 25; // Kadıköy
}

export function getTuryolSchedules(): RawOfficialTrip[] {
  const trips: RawOfficialTrip[] = [];
  const routes = snapshot.routes ?? [];

  routes.forEach((route, rIdx) => {
    const weekdaySet = new Set(route.weekdayTimes);
    const saturdaySet = new Set(route.saturdayTimes);
    const sundaySet = new Set(route.sundayTimes);
    const allTimes = Array.from(
      new Set([...route.weekdayTimes, ...route.saturdayTimes, ...route.sundayTimes]),
    ).sort();

    const estDurationMins = estimateLegMinutes(route.category, route.destination);
    const fallbackPrice = route.category === "ADALAR" ? "230 ₺" : "65 ₺";
    const resolvedPrice = route.price ?? "—";
    const platform = `${route.origin} Turyol İskelesi`;

    allTimes.forEach((depTime, tIdx) => {
      const estArr = addMinutes(depTime, estDurationMins);
      trips.push({
        id: `turyol-${route.origin.toLowerCase()}-${route.destination.toLowerCase()}-${rIdx}-${tIdx}`,
        origin: route.origin,
        destination: route.destination,
        operator: "Turyol",
        category: route.category,
        departureTime: depTime,
        // Resmî tabloda varış saati yok → arrivalTime boş, tahmini süre ayrı alanda.
        derivedArrivalTime: estArr,
        arrivalSource: "derived",
        platform,
        platformSource: "unknown",
        price: resolvedPrice,
        priceSource: route.price ? "official-operator" : "unknown",
        fareSourceUrl: snapshot.sourceUrl,
        runsWeekday: weekdaySet.has(depTime),
        runsSaturday: saturdaySet.has(depTime),
        runsSunday: sundaySet.has(depTime),
        lineName: `Turyol ${route.origin} - ${route.destination} Hattı`,
        sourceUrl: snapshot.sourceUrl,
        verifiedAt: snapshot.generatedAt,
      });
    });
  });

  // Çoklu kart düzeltmesi: Aynı iskeleden aynı saatte aynı gün bayraklarıyla
  // kalkan aynı kategori kayıtları tek fiziksel geminin ayrı satılan bacaklarıdır.
  const grouped = new Map<string, RawOfficialTrip[]>();
  for (const trip of trips) {
    const key = `${trip.origin}|${trip.departureTime}|${trip.runsWeekday}|${trip.runsSaturday}|${trip.runsSunday}`;
    const list = grouped.get(key);
    if (list) list.push(trip);
    else grouped.set(key, [trip]);
  }

  const mergedTrips: RawOfficialTrip[] = [];
  for (const group of grouped.values()) {
    const byCategory = new Map<string, RawOfficialTrip[]>();
    for (const t of group) {
      const cat = t.category ?? "DIGER";
      const list = byCategory.get(cat);
      if (list) list.push(t);
      else byCategory.set(cat, [t]);
    }
    for (const catGroup of byCategory.values()) {
      if (catGroup.length <= 1) {
        mergedTrips.push(...catGroup);
        continue;
      }
      const sorted = [...catGroup].sort((a, b) =>
        estimateLegMinutes(a.category as "BOGAZ" | "ADALAR", a.destination) -
        estimateLegMinutes(b.category as "BOGAZ" | "ADALAR", b.destination),
      );
      const target = sorted[sorted.length - 1];
      const hopStops: RawStop[] = sorted
        .slice(0, -1)
        .map((t) => ({
          name: t.destination,
          time: t.derivedArrivalTime ?? t.departureTime,
        }));
      mergedTrips.push({
        ...target,
        stops: hopStops,
        lineName: `Turyol ${target.origin} - ${target.destination} Hattı (${hopStops.map((s) => s.name).join(", ")} uğramalı)`,
      });
    }
  }

  return mergedTrips;
}

export function getTuryolSyncMetadata(): {
  generatedAt: string;
  routeCount: number;
  failures: { route: string; error: string }[];
} {
  return {
    generatedAt: snapshot.generatedAt,
    routeCount: (snapshot.routes ?? []).length,
    failures: snapshot.failures ?? [],
  };
}

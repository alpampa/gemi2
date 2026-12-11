import { describe, expect, it } from "vitest";
import { OFFICIAL_SCHEDULES_DATA } from "@/lib/data/official-schedules";
import {
  MAX_PLAUSIBLE_TRIP_MINUTES,
  hhmmToMinutes,
  sanitizeTripTiming,
  wrappedMinutesBetween,
} from "@/lib/utils/timetable-integrity";

/** Tüm resmî kayıtların zaman tutarlılığını denetler. */
function collectIssues() {
  const bad: string[] = [];
  for (const trip of OFFICIAL_SCHEDULES_DATA) {
    const dep = hhmmToMinutes(trip.departureTime);
    if (dep === null) continue;

    const timing = sanitizeTripTiming({
      departureTime: trip.departureTime,
      arrivalTime: trip.arrivalTime,
      stops: trip.stops,
    });

    // Motorun yayımlayacağı alanlar mantıklı olmalı.
    if (timing.arrivalTime) {
      const arr = hhmmToMinutes(timing.arrivalTime)!;
      const elapsed = wrappedMinutesBetween(dep, arr);
      if (elapsed < 1 || elapsed > MAX_PLAUSIBLE_TRIP_MINUTES) {
        bad.push(`${trip.id} varış süresi ${elapsed} dk`);
      }
    }

    if (timing.stops) {
      let prev = dep;
      for (const stop of timing.stops) {
        const m = hhmmToMinutes(stop.time);
        if (m === null) {
          bad.push(`${trip.id} durak saati geçersiz`);
          break;
        }
        const step = wrappedMinutesBetween(prev, m);
        if (step < 1 || step >= 720) {
          bad.push(`${trip.id} durak sırası bozuk (${stop.name} ${stop.time})`);
          break;
        }
        prev = m;
      }
    }
  }
  return bad;
}

describe("resmî tarife veri seti — zaman tutarlılığı", () => {
  it("yayımlanan hiçbir kayıtta varış kalkıştan önce / durak geriye gidiyor olamaz", () => {
    const bad = collectIssues();
    expect(bad).toEqual([]);
  }, 30000);

  it("bilinen bozuk kayıt (Karaköy→Kadıköy 18:25) kaynakta temizlenmiştir", () => {
    const trip = OFFICIAL_SCHEDULES_DATA.find((t) => t.id === "sh-2026-3872");
    expect(trip).toBeDefined();
    // Kaynaktaki sütun kayması: Moda 18:55 (varışla aynı), Bostancı 19:25 (varıştan sonra).
    // Veri dosyasından bu durak listesi kaldırıldı; varış 18:55 kalkışa göre mantıklı olduğu için korunur.
    expect(trip!.stops).toBeUndefined();
    expect(trip!.arrivalTime).toBe("18:55");

    // Aynı bozuk şekil yeniden gelirse motor yayımlamaz.
    const timing = sanitizeTripTiming({
      departureTime: "18:25",
      arrivalTime: "18:55",
      stops: [
        { name: "Eminönü", time: "18:35" },
        { name: "Moda", time: "18:55" },
        { name: "Bostancı", time: "19:25" },
      ],
    });
    expect(timing.stopsUnverified).toBe(true);
    expect(timing.stops).toBeUndefined();
  });

  it("bilinen bozuk kayıt (Eminönü→Üsküdar 06:40→06:25) varışı düşürür", () => {
    const trip = OFFICIAL_SCHEDULES_DATA.find((t) => t.id === "sh-2026-1753");
    expect(trip).toBeDefined();
    const timing = sanitizeTripTiming({
      departureTime: trip!.departureTime,
      arrivalTime: trip!.arrivalTime,
    });
    expect(timing.arrivalTime).toBeUndefined();
  });

  it("motorun ürettiği DTO'larda yayımlanan zaman sırası tutarlıdır", async () => {
    const { getLiveOrOfficialSchedules } = await import("@/lib/agents/timetable-engine");
    const res = await getLiveOrOfficialSchedules({
      nowMs: Date.parse("2026-11-05T00:00:00+03:00"),
    });

    const bad: string[] = [];
    for (const s of res.schedules) {
      const dep = hhmmToMinutes(s.departureTime);
      if (dep === null) continue;

      if (s.arrivalTime) {
        const arr = hhmmToMinutes(s.arrivalTime);
        if (arr === null) {
          bad.push(`${s.id}: geçersiz varış ${s.arrivalTime}`);
        } else {
          const elapsed = wrappedMinutesBetween(dep, arr);
          if (elapsed < 1 || elapsed > MAX_PLAUSIBLE_TRIP_MINUTES) {
            bad.push(`${s.id}: varış süresi ${elapsed} dk`);
          }
        }
      }

      if (s.stops && s.stops.length > 0) {
        let prev = dep;
        for (const stop of s.stops) {
          const m = hhmmToMinutes(stop.time);
          if (m === null) {
            bad.push(`${s.id}: geçersiz durak saati`);
            break;
          }
          const step = wrappedMinutesBetween(prev, m);
          if (step < 1 || step >= 720) {
            bad.push(`${s.id}: durak sırası bozuk (${stop.name})`);
            break;
          }
          prev = m;
        }
        if (s.stopsUnverified) bad.push(`${s.id}: doğrulanmamış durak yayımlanmış`);
      }
    }

    expect(bad).toEqual([]);
    expect(res.schedules.length).toBeGreaterThan(0);
    expect(res.schedules.every((trip) => trip.sourceUrl && trip.verifiedAt && trip.freshnessLevel !== "UNKNOWN")).toBe(true);
  }, 90000);
});

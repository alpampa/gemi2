import { describe, expect, it } from "vitest";
import {
  MAX_PLAUSIBLE_TRIP_MINUTES,
  hhmmToMinutes,
  sanitizeTripTiming,
  wrappedMinutesBetween,
} from "@/lib/utils/timetable-integrity";

describe("sanitizeTripTiming — zaman mantığı", () => {
  it("varış kalkıştan önceyse varışı yayımlamaz", () => {
    // Gerçek kayıt: sh-2026-1753 Eminönü→Üsküdar 06:40 → 06:25
    const r = sanitizeTripTiming({ departureTime: "06:40", arrivalTime: "06:25" });
    expect(r.arrivalTime).toBeUndefined();
    expect(r.issues.map((i) => i.code)).toContain("ARRIVAL_IMPLAUSIBLE");
  });

  it("aynı saatte kalkış/varış (süre 0) geçersizdir", () => {
    const r = sanitizeTripTiming({ departureTime: "00:00", arrivalTime: "00:00" });
    expect(r.arrivalTime).toBeUndefined();
  });

  it("gece yarısını aşan gerçek seferi korur", () => {
    const r = sanitizeTripTiming({ departureTime: "23:30", arrivalTime: "00:15" });
    expect(r.arrivalTime).toBe("00:15");
    expect(r.issues).toHaveLength(0);
  });

  it("makul olmayan uzun süreyi (gece yarısı bahanesiyle) kabul etmez", () => {
    const r = sanitizeTripTiming({ departureTime: "21:40", arrivalTime: "00:05" });
    // 145 dk: sınırın altında, gece yarısı seferi olarak korunur.
    expect(r.arrivalTime).toBe("00:05");
    expect(MAX_PLAUSIBLE_TRIP_MINUTES).toBeGreaterThan(145);

    const tooLong = sanitizeTripTiming({ departureTime: "21:40", arrivalTime: "01:30" });
    expect(tooLong.arrivalTime).toBeUndefined();
  });

  it("geriye giden durak listesini tümüyle yayımlamaz", () => {
    // Gerçek kayıt: Karaköy→Kadıköy 18:25, varış 18:55,
    // duraklar Moda 18:55 ve Bostancı 19:25 (varıştan sonra).
    const r = sanitizeTripTiming({
      departureTime: "18:25",
      arrivalTime: "18:55",
      stops: [
        { name: "Eminönü", time: "18:35" },
        { name: "Moda", time: "18:55" },
        { name: "Bostancı", time: "19:25" },
      ],
    });
    expect(r.stops).toBeUndefined();
    expect(r.stopsUnverified).toBe(true);
  });

  it("kalkıştan önceki durağı reddeder", () => {
    const r = sanitizeTripTiming({
      departureTime: "19:35",
      stops: [
        { name: "Kabataş", time: "19:20" },
        { name: "Moda", time: "20:05" },
      ],
    });
    expect(r.stopsUnverified).toBe(true);
  });

  it("aynı saatte iki durağı reddeder", () => {
    const r = sanitizeTripTiming({
      departureTime: "08:45",
      stops: [
        { name: "Fener", time: "08:55" },
        { name: "Balat", time: "08:55" },
        { name: "Eyüpsultan", time: "09:05" },
      ],
    });
    expect(r.stopsUnverified).toBe(true);
  });

  it("tutarlı durak listesini aynen korur", () => {
    const stops = [
      { name: "Eminönü", time: "06:50" },
      { name: "Karaköy", time: "07:00" },
    ];
    const r = sanitizeTripTiming({ departureTime: "06:40", arrivalTime: "07:20", stops });
    expect(r.stops).toEqual(stops);
    expect(r.stopsUnverified).toBeUndefined();
    expect(r.arrivalTime).toBe("07:20");
  });

  it("gece yarısını aşan durak zincirini korur", () => {
    const stops = [
      { name: "Üsküdar", time: "23:40" },
      { name: "Beşiktaş", time: "00:05" },
    ];
    const r = sanitizeTripTiming({ departureTime: "23:30", arrivalTime: "00:30", stops });
    expect(r.stops).toEqual(stops);
  });

  it("geçersiz formatlı varışı yayımlamaz", () => {
    const r = sanitizeTripTiming({ departureTime: "10:00", arrivalTime: "-" });
    expect(r.arrivalTime).toBeUndefined();
    expect(r.issues[0].code).toBe("ARRIVAL_NOT_VALID_TIME");
  });

  it("yardımcılar gece yarısı sarmasını doğru hesaplar", () => {
    expect(hhmmToMinutes("00:15")).toBe(15);
    expect(hhmmToMinutes("24:00")).toBeNull();
    expect(wrappedMinutesBetween(23 * 60 + 50, 10)).toBe(20);
  });
});

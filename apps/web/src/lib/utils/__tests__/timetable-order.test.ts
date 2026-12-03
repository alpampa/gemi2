import { describe, it, expect } from "vitest";
import { sortTripsForDisplay, tripListLabelKey } from "@/lib/utils/timetable-order";

/**
 * REGRESYON: 03.12.2026 09:53'te canlı site "Tüm Gün" modunda en üstte
 * 01:20 (TAMAMLANDI) seferini gösteriyordu ve başlık "Yaklaşan Sefer" diyordu.
 * Kullanıcı bunu yaklaşan sefer sanabilir. Bu test o davranışı kilitler.
 */

function trip(id: string, time: string, departed: boolean, targetIso: string) {
  return {
    id,
    dyn: {
      isDeparted: departed,
      currentDepartureTime: time,
      currentTargetIso: targetIso,
    },
  };
}

describe("sortTripsForDisplay — tüm gün modu", () => {
  it("geçmiş seferleri listenin başına koymaz", () => {
    const items = [
      trip("gece-0120", "01:20", true, "2026-12-03T01:20:00+03:00"),
      trip("sabah-0310", "03:10", true, "2026-12-03T03:10:00+03:00"),
      trip("ileri-1005", "10:05", false, "2026-12-03T10:05:00+03:00"),
      trip("ileri-0930", "09:30", false, "2026-12-03T09:30:00+03:00"),
    ];
    const sorted = sortTripsForDisplay(items, true);
    expect(sorted.map((s) => s.id)).toEqual([
      "ileri-0930",
      "ileri-1005",
      "gece-0120",
      "sabah-0310",
    ]);
  });

  it("geçmiş seferleri SİLMEZ (tarife bütünlüğü)", () => {
    const items = [trip("a", "01:20", true, "x"), trip("b", "10:00", false, "y")];
    expect(sortTripsForDisplay(items, true)).toHaveLength(2);
  });

  it("girdi dizisini değiştirmez", () => {
    const items = [trip("a", "01:20", true, "x"), trip("b", "10:00", false, "y")];
    const before = items.map((i) => i.id);
    sortTripsForDisplay(items, true);
    expect(items.map((i) => i.id)).toEqual(before);
  });

  it("yaklaşan seferler kendi içinde saat sırasına göre dizilir", () => {
    const items = [
      trip("c", "11:00", false, "z"),
      trip("a", "09:30", false, "x"),
      trip("b", "10:05", false, "y"),
    ];
    expect(sortTripsForDisplay(items, true).map((s) => s.id)).toEqual(["a", "b", "c"]);
  });
});

describe("sortTripsForDisplay — canlı mod", () => {
  it("en yakın kalkış en üstte (hedef ana göre)", () => {
    const items = [
      trip("sonra", "11:00", false, "2026-12-03T11:00:00+03:00"),
      trip("once", "10:00", false, "2026-12-03T10:00:00+03:00"),
    ];
    expect(sortTripsForDisplay(items, false).map((s) => s.id)).toEqual(["once", "sonra"]);
  });
});

describe("tripListLabelKey — başlık etiketi yanıltmaz", () => {
  it("tüm gün modunda 'Yaklaşan Sefer' denmez", () => {
    expect(tripListLabelKey(true)).toBe("allDayTrips");
    expect(tripListLabelKey(false)).toBe("activeTrips");
  });
});


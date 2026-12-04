import { describe, expect, it } from "vitest";
import { getTuryolSchedules, getTuryolSyncMetadata } from "../turyol-schedules";
import turyolSnapshot from "../turyol-scraped.json";

describe("Turyol canlı tarife verisi ve çoklu kart birleştirme", () => {
  const trips = getTuryolSchedules();

  it("snapshot metadata, sourceUrl ve verifiedAt damgasını eksiksiz taşır", () => {
    const meta = getTuryolSyncMetadata();
    expect(meta.failures).toEqual([]);
    expect(meta.routeCount).toBe(21);
    expect(Date.parse(meta.generatedAt)).not.toBeNaN();
    expect(trips.length).toBeGreaterThan(50);

    for (const t of trips) {
      expect(t.sourceUrl).toBe(turyolSnapshot.sourceUrl);
      expect(t.verifiedAt).toBe(turyolSnapshot.generatedAt);
      // Turyol varış saati yayımlamadığı için arrivalTime uydurulmaz, derivedArrivalTime taşınır
      expect(t.arrivalTime).toBeUndefined();
      expect(t.derivedArrivalTime).toMatch(/^\d{2}:\d{2}$/);
      expect(t.arrivalSource).toBe("derived");
    }
  });

  it("gidiş yönünde Eminönü 10:40 tek karttır: Büyükada hedef, ara adalar durak", () => {
    const t = trips.find(
      (x) => x.origin === "Eminönü" && x.destination === "Büyükada" && x.departureTime === "10:40",
    );
    expect(t).toBeDefined();
    expect(t?.stops?.map((s) => s.name)).toEqual(["Kınalıada", "Heybeliada"]);
    expect(t?.price).toBe("230 ₺");
    expect(t?.lineName).toContain("uğramalı");
    const separate = trips.filter(
      (x) =>
        x.origin === "Eminönü" &&
        x.departureTime === "10:40" &&
        x.category === "ADALAR" &&
        x.destination !== "Büyükada",
    );
    expect(separate.length).toBe(0);
  });

  it("dönüş yönünde Büyükada 15:15 tek karttır: Eminönü hedef, Kadıköy durak", () => {
    const t = trips.find(
      (x) => x.origin === "Büyükada" && x.destination === "Eminönü" && x.departureTime === "15:15",
    );
    expect(t).toBeDefined();
    expect(t?.stops?.map((s) => s.name)).toEqual(["Kadıköy"]);
    const separate = trips.filter(
      (x) => x.origin === "Büyükada" && x.departureTime === "15:15" && x.destination === "Kadıköy",
    );
    expect(separate.length).toBe(0);
  });

  it("boğaz hattında da aynı iskele+saat çift kayıt tek karta birleşir (Üsküdar 06:55)", () => {
    const t = trips.find(
      (x) => x.origin === "Üsküdar" && x.destination === "Karaköy" && x.departureTime === "06:55",
    );
    expect(t).toBeDefined();
    expect(t?.stops?.map((s) => s.name)).toEqual(["Eminönü"]);
    expect(t?.price).toBe("65 ₺");
    const separate = trips.filter(
      (x) => x.origin === "Üsküdar" && x.departureTime === "06:55" && x.destination === "Eminönü",
    );
    expect(separate.length).toBe(0);
  });

  it("Karaköy-Kadıköy mesai hattı yalnızca hafta içi aktiftir (Cumartesi/Pazar kapalı)", () => {
    const kkd = trips.filter((x) => x.origin === "Karaköy" && x.destination === "Kadıköy");
    expect(kkd.length).toBeGreaterThan(0);
    for (const t of kkd) {
      expect(t.runsWeekday).toBe(true);
      expect(t.runsSaturday).toBe(false);
      expect(t.runsSunday).toBe(false);
    }
  });

  it("hiçbir grupta aynı iskele+saat+bayrak+kategori kombinasyonu ikinci kez kart olmaz", () => {
    const seen = new Set<string>();
    for (const t of trips) {
      const k = `${t.origin}|${t.departureTime}|${t.runsWeekday}|${t.runsSaturday}|${t.runsSunday}|${t.category}`;
      expect(seen.has(k)).toBe(false);
      seen.add(k);
    }
  });
});

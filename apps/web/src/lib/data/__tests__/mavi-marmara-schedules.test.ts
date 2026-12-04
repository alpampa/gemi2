import { describe, it, expect } from "vitest";
import { getMaviMarmaraSchedules, getMaviMarmaraSyncMetadata } from "@/lib/data/mavi-marmara-schedules";
import { OFFICIAL_SCHEDULES_DATA } from "@/lib/data/official-schedules";
import maviMarmaraSnapshot from "@/lib/data/mavi-marmara-schedules.json";

const MM = getMaviMarmaraSchedules();
const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

describe("Mavi Marmara — canlı resmî tarife snapshot verisi", () => {
  it("snapshot kaynak metadata ve doğrulama damgasını eksiksiz taşır", () => {
    const meta = getMaviMarmaraSyncMetadata();
    expect(meta.failures).toEqual([]);
    expect(meta.routeCount).toBe(21);
    expect(Date.parse(meta.generatedAt)).not.toBeNaN();
    expect(MM.length).toBeGreaterThan(80);
    for (const t of MM) {
      expect(t.sourceUrl).toMatch(/^https:\/\/mavimarmara\.net\/tarifeler\//);
      expect(t.verifiedAt).toBe(maviMarmaraSnapshot.generatedAt);
    }
  });

  it("hiçbir sefer gece 00:00-04:59 arası kalkmaz (uydurma gece seferi yok)", () => {
    const nightAnomalies = MM.filter((t) => {
      const h = parseInt(t.departureTime.slice(0, 2), 10);
      return h >= 0 && h < 5;
    });
    expect(nightAnomalies).toHaveLength(0);
  });

  it("id'ler ve (kalkış, varış, saat) kombinasyonları benzersizdir", () => {
    const ids = new Set<string>();
    const keys = new Set<string>();
    for (const t of MM) {
      expect(ids.has(t.id)).toBe(false);
      ids.add(t.id);
      const key = `${t.origin}→${t.destination}@${t.departureTime}`;
      expect(keys.has(key)).toBe(false);
      keys.add(key);
    }
  });

  it("bütün kalkış/varış/durak saatleri HH:mm formatında ve kronolojiktir", () => {
    const toMin = (hhmm: string) => {
      const [h, m] = hhmm.split(":").map(Number);
      return h * 60 + m;
    };
    for (const t of MM) {
      expect(t.departureTime).toMatch(timeRegex);
      expect(t.arrivalTime).toMatch(timeRegex);
      const dep = toMin(t.departureTime);
      const stops = t.stops ?? [];
      for (let i = 0; i < stops.length; i++) {
        expect(stops[i].time).toMatch(timeRegex);
        if (i > 0) expect(toMin(stops[i].time)).toBeGreaterThan(toMin(stops[i - 1].time));
        expect(toMin(stops[i].time)).toBeGreaterThan(dep);
        expect(toMin(stops[i].time)).toBeLessThan(toMin(t.arrivalTime!));
      }
      expect(toMin(t.arrivalTime!)).toBeGreaterThan(dep);
    }
  });

  it("yıldızlı (*) seferler Pazar/Tatil günü kapalıdır, diğerleri açıktır", () => {
    const starredKeys = new Set<string>();
    for (const route of maviMarmaraSnapshot.routes) {
      for (const row of route.rows) {
        if (row.starred) starredKeys.add(`${route.origin}@${row.time}`);
      }
    }
    expect(starredKeys.size).toBeGreaterThan(0);

    for (const t of MM) {
      if (starredKeys.has(`${t.origin}@${t.departureTime}`)) {
        expect(t.runsSunday).toBe(false);
        expect(t.runsWeekday).toBe(true);
        expect(t.runsSaturday).toBe(true);
      } else {
        expect(t.runsSunday).toBe(true);
      }
    }
  });

  it("Turizm hatları (Beşiktaş / Kabataş / Eminönü ↔ Adalar) resmî varış saatleriyle yer alır", () => {
    const bes = MM.filter((t) => t.origin === "Beşiktaş" && t.destination === "Büyükada");
    expect(bes.length).toBeGreaterThan(0);
    expect(bes[0].arrivalSource).toBe("official");
    expect(bes[0].stops?.map((s) => s.name)).toEqual(["Kabataş", "Eminönü", "Heybeliada"]);

    const ret = MM.filter((t) => t.origin === "Büyükada" && t.destination === "Beşiktaş");
    expect(ret.length).toBeGreaterThan(0);
    expect(ret[0].stops?.map((s) => s.name)).toEqual(["Heybeliada", "Eminönü", "Kabataş"]);
  });

  it("Bostancı 23:00'te iki AYRI sefer vardır: kısa hat Kınalıada-Burgazada, uzun hat Heybeliada-Büyükada", () => {
    const bos2300 = MM.filter((t) => t.origin === "Bostancı" && t.departureTime === "23:00");
    expect(bos2300).toHaveLength(2);

    const short = bos2300.find((t) => t.destination === "Burgazada");
    const long = bos2300.find((t) => t.destination === "Büyükada");
    expect(short).toBeDefined();
    expect(long).toBeDefined();

    expect((short!.stops ?? []).map((s) => s.name)).toEqual(["Kınalıada"]);
    expect(short!.arrivalTime).toBe("23:40");
    expect(short!.stops!.some((s) => s.name === "Heybeliada")).toBe(false);

    expect((long!.stops ?? []).map((s) => s.name)).toEqual(["Heybeliada"]);
    expect(long!.arrivalTime).toBe("23:50");
    expect(long!.stops!.some((s) => s.name === "Kınalıada")).toBe(false);
    expect(short!.id).not.toBe(long!.id);
  });

  it("hiçbir Bostancı kısa hat seferi Büyükada'ya, uzun hat seferi Kınalıada/Burgazada'ya uğramaz", () => {
    for (const t of MM.filter((x) => x.origin === "Bostancı" && x.destination === "Burgazada")) {
      const stopNames = (t.stops ?? []).map((s) => s.name);
      expect(stopNames).not.toContain("Heybeliada");
      expect(stopNames).not.toContain("Büyükada");
      expect(stopNames).toContain("Kınalıada");
    }
    for (const t of MM.filter((x) => x.origin === "Bostancı" && x.destination === "Büyükada")) {
      const stopNames = (t.stops ?? []).map((s) => s.name);
      expect(stopNames).not.toContain("Kınalıada");
      expect(stopNames).not.toContain("Burgazada");
      expect(stopNames).toContain("Heybeliada");
    }
  });

  it("tüm MM kayıtları OFFICIAL_SCHEDULES_DATA'e eklenir", () => {
    const mmInFull = OFFICIAL_SCHEDULES_DATA.filter((t) => t.operator === "Mavi Marmara");
    expect(mmInFull).toHaveLength(MM.length);
  });
});

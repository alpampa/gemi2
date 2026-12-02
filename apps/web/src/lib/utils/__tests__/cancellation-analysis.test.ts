import { describe, expect, it } from "vitest";
import {
  buildOperatorCancellationRows,
  classifyCancellationItem,
  extractAffectedStops,
  extractHhmmList,
  findAlternativeTrips,
  isCancellationAnnouncement,
  selectActiveCancellationAnnouncements,
} from "@/lib/utils/cancellation-analysis";
import type { OperatorAnnouncement } from "@/lib/types/announcement";

/**
 * 02.12.2026 Şehir Hatları duyurusu — resmî sayfadan BİREBİR alınmış gövde.
 * Testte bu metin sabittir; üretim verisi değildir.
 */
const SH_BODY = `02.12.2026
Değerli yolcularımız,
Elverişsiz hava koşulları sebebiyle aşağıdaki hatlardaki seferlerimiz gerçekleştirilemeyecektir.
Rumeli Kavağı-Eminönü seferlerinin Emirgan uğraması
Çengelköy-Kabataş Hattı seferinin Kuzguncuk uğraması
Bostancı-Moda-Karaköy-Kabataş Hattı seferlerinin Moda uğraması
Büyükada-Sedef Adası Hattı seferleri
Çengelköy-İstinye Ring Hattı seferlerinin Emirgan uğraması
Boğaz Turu
Kısa Boğaz Turu
Bilgilerinize sunarız.`;

function istanbulToday(nowMs: number = Date.now()): string {
  const p = new Intl.DateTimeFormat("tr-TR", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .format(new Date(nowMs))
    .split(".");
  return `${p[0]}.${p[1]}.${p[2]}`;
}

function shAnnouncement(overrides: Partial<OperatorAnnouncement> = {}): OperatorAnnouncement {
  return {
    id: "sh-status-today",
    operator: "Şehir Hatları",
    title: "İptal Seferler",
    body: SH_BODY,
    type: "CANCELLED_TRIPS",
    publishedAt: istanbulToday(),
    publishedAtSource: "SOURCE",
    sourceUrl: "https://sehirhatlari.istanbul/tr/iptal-seferler",
    sourceVerified: true,
    ...overrides,
  };
}

describe("classifyCancellationItem — gerçek 02.12.2026 metni", () => {
  it("uğrak iptalini tam sefer iptalinden ayırır (Emirgan örneği)", () => {
    const effect = classifyCancellationItem(
      "Rumeli Kavağı-Eminönü seferlerinin Emirgan uğraması"
    );
    expect(effect.kind).toBe("STOP_SKIP");
    expect(effect.skippedStops).toEqual(["Emirgan"]);
    expect(effect.routeText).toBe("Rumeli Kavağı-Eminönü");
    expect(effect.confidence).toBe("CONFIRMED");
  });

  it("çok iskeleli hattın uğrağını (Moda) doğru çıkarır", () => {
    const effect = classifyCancellationItem(
      "Bostancı-Moda-Karaköy-Kabataş Hattı seferlerinin Moda uğraması"
    );
    expect(effect.kind).toBe("STOP_SKIP");
    expect(effect.skippedStops).toEqual(["Moda"]);
    expect(effect.routeText).toBe("Bostancı-Moda-Karaköy-Kabataş");
  });

  it("hat düzeyi maddeyi (Boğaz Turu) uğrak iptali saymaz", () => {
    const effect = classifyCancellationItem("Boğaz Turu");
    expect(effect.kind).toBe("ROUTE");
    expect(effect.skippedStops).toEqual([]);
    expect(effect.confidence).toBe("CONFIRMED");
  });

  it("hat düzeyi maddeyi (Büyükada-Sedef Adası) ROUTE olarak sınıflar", () => {
    const effect = classifyCancellationItem("Büyükada-Sedef Adası Hattı seferleri");
    expect(effect.kind).toBe("ROUTE");
    expect(effect.confidence).toBe("CONFIRMED");
  });

  it("saat içeren maddeyi FULL_TRIP, aralığı TIME_RANGE yapar", () => {
    expect(classifyCancellationItem("14:30 Beşiktaş-Kadıköy seferi iptal").kind).toBe(
      "FULL_TRIP"
    );
    expect(
      classifyCancellationItem("12:00-15:00 arasında tüm seferler iptal").kind
    ).toBe("TIME_RANGE");
  });

  it("güzergâh değişikliğini ayrı sınıflar", () => {
    const effect = classifyCancellationItem(
      "Kadıköy hattında güzergâh değişikliği yapılacaktır"
    );
    expect(effect.kind).toBe("ROUTE_CHANGE");
  });

  it("çıpası olmayan ifadeyi belirsiz sayar (yolcuya kesin iptal denmez)", () => {
    const effect = classifyCancellationItem("Duyuru: iptal edilecektir.");
    expect(effect.kind).toBe("ROUTE");
    expect(effect.confidence).toBe("UNCERTAIN");
  });

  it("saatleri tekrarsız ve sırayla çıkarır", () => {
    expect(extractHhmmList("09:30 ve 11:30, sonra 09:30")).toEqual(["09:30", "11:30"]);
  });

  it("tanınmayan iskeleyi uydurmaz", () => {
    expect(extractAffectedStops("Kurgusal İskele uğraması")).toEqual([]);
  });
});

describe("isCancellationAnnouncement / selectActiveCancellationAnnouncements", () => {
  it("bugünün doğrulanmış iptal duyurusunu kabul eder", () => {
    expect(isCancellationAnnouncement(shAnnouncement())).toBe(true);
  });

  it("dünün duyurusunu yayımlamaz", () => {
    expect(
      isCancellationAnnouncement(shAnnouncement({ publishedAt: "01.12.2026" }))
    ).toBe(false);
  });

  it("kaynağı doğrulanmamış duyuruyu yayımlamaz", () => {
    expect(
      isCancellationAnnouncement(shAnnouncement({ sourceVerified: false }))
    ).toBe(false);
  });

  it("'iptal yok' duyurusunu iptal saymaz", () => {
    expect(
      isCancellationAnnouncement(
        shAnnouncement({
          title: "İptal sefer bulunmamaktadır",
          body: "Bugün iptal sefer bulunmamaktadır.",
        })
      )
    ).toBe(false);
  });

  it("aynı duyuruyu bir kez döndürür", () => {
    const a = shAnnouncement();
    expect(selectActiveCancellationAnnouncements([a, a])).toHaveLength(1);
  });
});

describe("buildOperatorCancellationRows", () => {
  it("firma başına tek satır üretir ve madde sırasını korur", () => {
    const rows = buildOperatorCancellationRows({
      announcements: [shAnnouncement()],
      cancelledTrips: [],
    });
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row.operator).toBe("Şehir Hatları");
    expect(row.slug).toBe("sehir-hatlari");
    expect(row.status).toBe("HAS_CANCELLATIONS");
    // 4 uğrak + 3 hat maddesi
    expect(row.items).toHaveLength(7);
    // Uğrak iptalleri "uğraması iptal" olarak yazılır; tam sefer iptali gibi DEĞİL.
    expect(row.items).toContain("Emirgan uğraması iptal (Rumeli Kavağı-Eminönü)");
    expect(row.items).toContain("Emirgan uğraması iptal (Çengelköy-İstinye)");
    expect(row.items).toContain("Kuzguncuk uğraması iptal (Çengelköy-Kabataş)");
    expect(row.items).toContain("Moda uğraması iptal (Bostancı-Moda-Karaköy-Kabataş)");
    expect(row.items).toContain("Boğaz Turu");
    expect(row.items.some((i) => i.includes("→"))).toBe(false);
  });

  it("aynı saat/güzergâhın hafta içi + hafta sonu varyantını tek kez gösterir", () => {
    const rows = buildOperatorCancellationRows({
      announcements: [],
      cancelledTrips: [
        {
          tripId: "a",
          operator: "Dentur Avrasya",
          departureTime: "14:30",
          origin: "Büyükada",
          destination: "Beşiktaş",
        },
        {
          tripId: "b",
          operator: "Dentur Avrasya",
          departureTime: "14:30",
          origin: "Büyükada",
          destination: "Beşiktaş",
        },
      ],
    });
    expect(rows[0].items).toEqual(["14:30 Büyükada → Beşiktaş İPTAL"]);
  });

  it("iptal yoksa satır üretmez; yalnızca doğrulanamayan kaynak için satır açar", () => {
    expect(
      buildOperatorCancellationRows({ announcements: [], cancelledTrips: [] })
    ).toEqual([]);

    const rows = buildOperatorCancellationRows({
      announcements: [],
      cancelledTrips: [],
      unverified: [
        {
          operator: "Mavi Marmara",
          reason: "Resmî site isteği reddetti (HTTP 403); iptal bilgisi doğrulanamadı.",
        },
      ],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("UNVERIFIED_ONLY");
    expect(rows[0].items).toEqual([]);
  });

  it("iptal edilmiş seferi madde olarak yazar, uğrak maddesinden önce", () => {
    const rows = buildOperatorCancellationRows({
      announcements: [shAnnouncement()],
      cancelledTrips: [
        {
          tripId: "sh-1",
          operator: "Şehir Hatları",
          departureTime: "09:30",
          origin: "Beşiktaş",
          destination: "Büyükada",
        },
      ],
    });
    expect(rows[0].items[0]).toBe("09:30 Beşiktaş → Büyükada İPTAL");
    expect(rows[0].items[1]).toBe("Emirgan uğraması iptal (Rumeli Kavağı-Eminönü)");
  });
});

describe("findAlternativeTrips", () => {
  const schedules = [
    { id: "t1", operator: "Dentur Avrasya", origin: "Beşiktaş", destination: "Büyükada", departureTime: "09:30" },
    { id: "t2", operator: "Dentur Avrasya", origin: "Beşiktaş", destination: "Büyükada", departureTime: "11:30" },
    { id: "t3", operator: "Dentur Avrasya", origin: "Beşiktaş", destination: "Büyükada", departureTime: "14:30" },
    { id: "t4", operator: "Turyol", origin: "Beşiktaş", destination: "Büyükada", departureTime: "10:30" },
    { id: "t5", operator: "Dentur Avrasya", origin: "Büyükada", destination: "Beşiktaş", departureTime: "12:30" },
  ];

  it("iptal edileni önermez, aynı hat ve firmadan sonraki seferi önerir", () => {
    const alts = findAlternativeTrips({
      cancelled: [
        {
          tripId: "t1",
          operator: "Dentur Avrasya",
          departureTime: "09:30",
          origin: "Beşiktaş",
          destination: "Büyükada",
        },
      ],
      schedules,
      limitPerTrip: 1,
    });
    expect(alts.map((a) => a.tripId)).toEqual(["t2"]);
    expect(alts[0].waitMinutes).toBe(120);
  });

  it("ters yöndeki ve başka firmadaki seferi alternatif saymaz", () => {
    const alts = findAlternativeTrips({
      cancelled: [
        {
          tripId: "t1",
          operator: "Dentur Avrasya",
          departureTime: "09:30",
          origin: "Beşiktaş",
          destination: "Büyükada",
        },
      ],
      schedules,
    });
    const ids = alts.map((a) => a.tripId);
    expect(ids).not.toContain("t4");
    expect(ids).not.toContain("t5");
  });

  it("pencere dışındaki seferi önermez", () => {
    const alts = findAlternativeTrips({
      cancelled: [
        {
          tripId: "t1",
          operator: "Dentur Avrasya",
          departureTime: "09:30",
          origin: "Beşiktaş",
          destination: "Büyükada",
        },
      ],
      schedules,
      maxWaitMinutes: 60,
    });
    expect(alts).toEqual([]);
  });
});

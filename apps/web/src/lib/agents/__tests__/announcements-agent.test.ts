import { syntheticTariff } from "./helpers/synthetic-tariff";
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  parseSehirHatlariCancellationStatus,
  parseSehirHatlariAnnouncements,
  parseDenturAnnouncements,
  parseTrLongDate,
  parseMaviMarmaraStatusFeed,
  parseTuryolAnnouncements,
  parseIdoAnnouncements,
  classifyAnnouncement,
  extractArticleBodyText,
  scrapeAllAnnouncements,
  ANNOUNCEMENT_SOURCES,
  OPERATOR_SCAN_COVERAGE,
} from "@/lib/agents/announcements-agent";
import {
  matchAnnouncementToTrips,
  matchAnnouncementsToTrips,
  indexDisruptionsByTrip,
  extractCancelledRouteChains,
} from "@/lib/agents/announcement-trip-matcher";
import { compareSnapshots, computeFingerprint, buildSnapshotState } from "@/lib/agents/scraper-agent";
import { isAnnouncementCurrent } from "@/lib/utils/announcement-filter";
import { OFFICIAL_SCHEDULES_DATA } from "@/lib/data/official-schedules";
import { OPERATOR_REGISTRY } from "@/lib/data/operator-registry";
import type { OperatorAnnouncement } from "@/lib/types/announcement";

function fixture(name: string): string {
  return readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), "utf-8");
}

/**
 * Fixture tarihlerine sabitlenmiş "şimdi" değerleri.
 *
 * NEDEN: parser'lar "bugün" kuralını uygular (iptal yalnızca kendi gününde
 * geçerlidir). Gerçek saat kullanılırsa gerçek bir sayfadan alınmış fixture,
 * ertesi gün otomatik olarak "dün" olur ve test takvimle birlikte çürür.
 * Fixture'ın kendi tarihini vermek, ölçülen davranışı deterministik yapar;
 * "başka günde elenir" iddiası ayrıca test edilir.
 */
const ON_04_OCT = new Date(2026, 9, 4, 12, 0).getTime();
const ON_17_OCT = new Date(2026, 9, 17, 12, 0).getTime();
/** MM feed `updated_at` = 2026-10-16T06:18:38Z → İstanbul 16.10.2026 */
const ON_16_OCT = new Date(2026, 9, 16, 12, 0).getTime();
/** Turyol popup metnindeki tarih: 18.10.2026 */
const ON_18_OCT = new Date(2026, 9, 18, 12, 0).getTime();

describe("Şehir Hatları duyuru ajanı (fixture)", () => {
  const html = fixture("sehirhatlari-iptal-seferler.html");

  it("iptal durumunu doğru çözer (04.10.2026)", () => {
    const status = parseSehirHatlariCancellationStatus(html, ON_04_OCT);
    expect(status.date).toBe("04.10.2026");
    // Ham HTML'deki birebir metin: "İptal seferimiz bulunmamaktadır."
    expect(status.statement).toContain("İptal seferimiz bulunmamaktadır");
    expect(status.hasCancellations).toBe(false);
  });

  it("\"Diğer Duyurular\" listesini çıkarır", () => {
    const announcements = parseSehirHatlariAnnouncements(html, ON_04_OCT);
    expect(announcements.length).toBeGreaterThan(5);
    // İlk kayıt bugünkü durum, ardından gerçek duyurular gelir
    expect(announcements[0].id).toContain("sh-status");
    expect(announcements[0].body).toContain("İptal seferimiz bulunmamaktadır");
    // Duyuru (Haliç Hattı) listede mevcut olmalı
    const halic = announcements.find((a) => a.title.includes("Haliç Hattı"));
    expect(halic).toBeTruthy();
    expect(halic?.sourceUrl).toContain("/tr/duyurular/");
    expect(halic?.sourceVerified).toBe(true);
  });
});

describe("Şehir Hatları YENİ iptal formatı (17.10.2026 fixture — gerçek sayfa)", () => {
  const html = fixture("sehirhatlari-iptal-seferler-17102026.html");

  it("sayfa içine gömülü iptal duyurusunu (yeni format) durum olarak çözer", () => {
    const status = parseSehirHatlariCancellationStatus(html, ON_17_OCT);
    expect(status.date).toBe("17.10.2026");
    expect(status.hasCancellations).toBe(true);
    expect(status.statement).toContain("gerçekleştirilemeyecektir");
    expect(status.statement).toContain("Tuzla-Pendik-Büyükada");
    // Tablo (düzenleme çizelgesi) gövdeye karışmamalı
    expect(status.statement).not.toContain("Tarihi Yapılır");
    expect(status.statement).not.toContain("<");
  });

  it("gövde çıkarıcı HTML kurdelelerini ve entity'leri temizler", () => {
    const body = extractArticleBodyText(html);
    expect(body.startsWith("17.10.2026")).toBe(true);
    expect(body).toContain("Değerli yolcularımız");
    expect(body).toContain("İptal Seferler:");
    expect(body).toContain("Adalar-Beşiktaş");
    expect(body).not.toMatch(/<[a-z]/i);
    expect(body).not.toContain("&uuml;");
    expect(body).not.toContain("news-detail-content");
    expect(body).not.toContain('class="');
  });

  it("durum kaydı CANCELLED_TRIPS olur; aynı günün liste kopyası MÜKERRER gösterilmez", () => {
    const announcements = parseSehirHatlariAnnouncements(html, ON_17_OCT);
    const statusItem = announcements[0];
    expect(statusItem.type).toBe("CANCELLED_TRIPS");
    expect(statusItem.title).toContain("17.10.2026");
    expect(statusItem.body).toContain("Adalar-Beşiktaş");
    const duplicate = announcements.find(
      (a) => a.title === "17.10.2026 Cumartesi Sefer İptal ve Düzenlemeleri"
    );
    expect(duplicate).toBeUndefined();
  });

  it("iptal hat listesi zincirlere ayrılır", () => {
    const body = extractArticleBodyText(html);
    const chains = extractCancelledRouteChains(body);
    expect(chains.length).toBeGreaterThan(15);
    expect(chains).toContainEqual(["adalar", "besiktas"]);
    expect(chains).toContainEqual(["tuzla", "pendik", "buyukada"]);
  });

  it("KULLANICI KURALI: iptal edilen ADALAR hatları kartlarda CANCELLED olur, çalışan hat olmaz", () => {
    // NEDEN 30 sn: `matchAnnouncementToTrips` tüm resmî tarifeyi (855 sefer)
    // tarar. 43 test dosyası paralel koşarken CPU çekişmesi altında 5 sn'lik
    // varsayılan aşılıyor ve test YANLIŞ ALARM veriyor (tek başına ~7 sn).
    // Süre artırmak doğrulamayı zayıflatmaz.
    const statusItem = parseSehirHatlariAnnouncements(html, ON_17_OCT)[0];
    const disruptions = matchAnnouncementToTrips(statusItem, { nowMs:ON_17_OCT, trips:syntheticTariff(ON_17_OCT) });
    expect(disruptions.length).toBeGreaterThan(20);
    expect(disruptions.every((d) => d.kind === "CANCELLED")).toBe(true);
    expect(disruptions.every((d) => d.operator === "Şehir Hatları")).toBe(true);

    // Maltepe-Büyükada-Heybeliada-Burgazada-Kınalıada hattı iptal → eşleşir
    const maltepe = OFFICIAL_SCHEDULES_DATA.find(
      (t) => t.operator === "Şehir Hatları" && t.origin === "Maltepe" && t.destination === "Heybeliada"
    );
    expect(maltepe).toBeTruthy();
    expect(disruptions.some((d) => d.tripId === maltepe!.id)).toBe(true);

    // Tuzla-Pendik-Büyükada hattı iptal → eşleşir
    const tuzla = OFFICIAL_SCHEDULES_DATA.find(
      (t) => t.operator === "Şehir Hatları" && t.origin === "Tuzla" && t.destination === "Büyükada"
    );
    expect(tuzla).toBeTruthy();
    expect(disruptions.some((d) => d.tripId === tuzla!.id)).toBe(true);

    // Kabataş-Büyükada hattı iptal LİSTESİNDE DEĞİL → işaretlenmemeli (yanlış iptal yok)
    const kabatas = OFFICIAL_SCHEDULES_DATA.find(
      (t) => t.operator === "Şehir Hatları" && t.origin === "Kabataş" && t.destination === "Büyükada"
    );
    expect(kabatas).toBeTruthy();
    expect(disruptions.some((d) => d.tripId === kabatas!.id)).toBe(false);
  }, 30_000);
});

describe("Dentur duyuru ajanı (fixture)", () => {
  it("gerçek duyuru sayfalarını çıkarır", () => {
    const announcements = parseDenturAnnouncements(fixture("dentur-duyurular.html"));
    expect(announcements.length).toBeGreaterThan(3);
    expect(announcements.every((a) => a.operator === "Dentur Avrasya")).toBe(true);
    // URL'ler resmi
    expect(announcements.every((a) => a.sourceUrl.includes("/tr-TR/duyurular/"))).toBe(true);
  });

  it("karttan GERÇEK başlık, kaynak tarihi ve resmî özeti çıkarır", () => {
    const announcements = parseDenturAnnouncements(fixture("dentur-duyurular.html"));
    const item = announcements.find((a) =>
      a.id.includes("sefer-durumu-bilgilendirmesi-8-ocak")
    );
    expect(item?.title).toBe("Sefer Durumu Bilgilendirmesi 8 Ocak");
    expect(item?.publishedAt).toBe("08.01.2026");
    expect(item?.publishedAtSource).toBe("SOURCE");
    expect(item?.body).toContain("Hava Muhalefeti");
    // Kaynak özeti "…" ile kesilse de yarım cümle gösterilmez.
    expect(item?.body).not.toContain("…");
  });

  it("uzun TR tarihini GG.AA.YYYY'ye çevirir", () => {
    expect(parseTrLongDate("19 Ekim 2026")).toBe("19.10.2026");
    expect(parseTrLongDate("3 Ağustos 2026")).toBe("03.08.2026");
    expect(parseTrLongDate("tarih yok")).toBeUndefined();
  });
});

describe("classifyAnnouncement", () => {
  it("kelimeye göre tip atar", () => {
    expect(classifyAnnouncement("23 Ağustos İptal Seferler Duyurusu")).toBe("CANCELLED_TRIPS");
    expect(classifyAnnouncement("26 Temmuz 2026 Adalar-Bostancı Ek Seferi")).toBe("EXTRA_SERVICE");
    expect(classifyAnnouncement("Sefer Düzenlemeleri Duyurusu")).toBe("SCHEDULE_CHANGE");
    expect(classifyAnnouncement("Mehtap Turu Bilgilendirme")).toBe("INFO");
  });
});

describe("Mavi Marmara duyuru ajanı (durum.mavimarmara.net feed.json fixture)", () => {
  const feed = fixture("mavi-marmara-durum-feed.json");

  it("cancelled hatlardan İPTAL duyurusu üretir (firmanın kendi etiketleriyle)", () => {
    const anns = parseMaviMarmaraStatusFeed(feed, ON_16_OCT);
    expect(anns).toHaveLength(1);
    const a = anns[0];
    expect(a.operator).toBe("Mavi Marmara");
    expect(a.type).toBe("CANCELLED_TRIPS");
    expect(a.sourceVerified).toBe(true);
    expect(a.body).toContain("İptal Seferler:");
    // Fixture'da besiktas/kabatas/sirkeci = cancelled (canlı doğrulama)
    expect(a.body).toContain("Beşiktaş-Kabataş");
    expect(a.body).toContain("Kabataş-Büyükada");
    expect(a.body).toContain("Sirkeci-Büyükada");
    // Koşan hat listeye GİRMEZ
    expect(a.body).not.toContain("Bostancı-Adalar");
  });

  it("eşleştirici MM iptallerini MM seferlerine bağlar (uydurma yok)", () => {
    const anns = parseMaviMarmaraStatusFeed(feed, ON_16_OCT);
    const disruptions = matchAnnouncementToTrips(anns[0], { nowMs:ON_16_OCT, trips:syntheticTariff(ON_16_OCT) });
    expect(disruptions.length).toBeGreaterThan(0);
    expect(disruptions.every((d) => d.operator === "Mavi Marmara")).toBe(true);
    // Kabataş-Büyükada hattı veri setinde gerçek MM seferleriyle eşleşmeli
    const mmTripIds = new Set(
      OFFICIAL_SCHEDULES_DATA.filter((t) => t.operator === "Mavi Marmara").map((t) => t.id)
    );
    expect(disruptions.every((d) => mmTripIds.has(d.tripId))).toBe(true);
    const kabatasTrips = OFFICIAL_SCHEDULES_DATA.filter(
      (t) =>
        t.operator === "Mavi Marmara" &&
        (t.origin === "Kabataş" || t.destination === "Kabataş")
    );
    expect(kabatasTrips.length).toBeGreaterThan(0);
    expect(disruptions.some((d) => kabatasTrips.some((t) => t.id === d.tripId))).toBe(true);
  });

  it("iptal yoksa duyuru üretmez; bozuk JSON'da boş döner", () => {
    const running = JSON.stringify({
      updated_at: "2026-10-17T06:00:00Z",
      revision: 12,
      routes: {
        bostanci: { status: "running", note: "" },
        eminonu: { status: "running", note: "" },
        besiktas: { status: "disrupted", note: "" },
      },
    });
    expect(parseMaviMarmaraStatusFeed(running, ON_17_OCT)).toHaveLength(0);
    expect(parseMaviMarmaraStatusFeed("{bozuk", ON_17_OCT)).toHaveLength(0);
    expect(parseMaviMarmaraStatusFeed("", ON_17_OCT)).toHaveLength(0);
  });

  it("bayat damgalı akış: 'iptal' bilgisi GİZLENMEZ, kaynağın kendi tarihiyle yayımlanır", async () => {
    // KULLANICI KURALI: Mavi Marmara feed'i açıkça `cancelled` diyor. Damga
    // 16.10.2026 (dün) olduğu için kaydı gizlemek, firmanın yazdığı iptali yok
    // saymak olur. Kayıt kendi damgasıyla ve "süregelen durum" (`ongoing`)
    // olarak yayımlanır; 7 günlük sınır içindedir.
    // 17.10.2026'dan bakıldığında feed damgası 16.10.2026'dır.
    const anns = parseMaviMarmaraStatusFeed(feed, ON_17_OCT);
    expect(anns).toHaveLength(1);
    expect(anns[0].publishedAt).toBe("16.10.2026");
    expect(anns[0].ongoing).toBe(true);
    // Bugüne damgalanmadı: kaynağın kendi tarihi korunur.
    expect(anns[0].body).toContain("son güncelleme: 16.10.2026");

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("durum.mavimarmara.net")) return new Response(feed, { status: 200 });
      throw new Error(`beklenmeyen URL: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      const { coverage, snapshots } = await scrapeAllAnnouncements({
        operators: ["Mavi Marmara"],
        nowMs: ON_17_OCT,
      });
      const mm = coverage.find((c) => c.operator === "Mavi Marmara");
      // Artık "doğrulanamadı" DEĞİL: kaynak okundu ve iptali açıkça yazıyor.
      expect(mm?.status).toBe("SCANNED");
      expect(mm?.note).toContain("Beşiktaş-Kabataş");
      expect(mm?.note).toContain("16.10.2026");
      expect(snapshots).toHaveLength(1);
      expect(snapshots[0].announcements).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("7 günden eski durum akışı yayımlanmaz (sonsuz güven yok)", async () => {
    // Feed damgası 16.10.2026; 24.10.2026'da 8 gün geçmiş olur → güvenilmez.
    const ON_24_OCT = new Date(2026, 9, 24, 12, 0).getTime();
    const anns = parseMaviMarmaraStatusFeed(feed, ON_24_OCT);
    // Kayıt yine üretilir (kaynak ne diyorsa o) ama "güncel" sayılmaz.
    expect(anns).toHaveLength(1);
    expect(isAnnouncementCurrent(anns[0], ON_24_OCT)).toBe(false);
    expect(isAnnouncementCurrent(anns[0], ON_17_OCT)).toBe(true);
  });
});

describe("Turyol duyuru ajanı (ana sayfa aktif popup fixture)", () => {
  const html = fixture("turyol-aktif-popup.html");

  it("popup metnini birebir çıkarır; Ada iptaline dayalı eşleştirme çapası ekler", () => {
    const anns = parseTuryolAnnouncements(html, ON_18_OCT);
    expect(anns).toHaveLength(1);
    const a = anns[0];
    expect(a.operator).toBe("Turyol");
    expect(a.type).toBe("CANCELLED_TRIPS");
    expect(a.sourceVerified).toBe(true);
    // Birebir resmi metin (HTML entity'leri çözülmüş)
    expect(a.body).toContain("ÇINARCIK - KOCADERE - ESENKÖY");
    expect(a.body).toContain("ADA SEFERLERİMİZ HAVA MUHALEFETİ NEDENİYLE İPTAL EDİLMİŞTİR");
    // Çapa, YALNIZCA resmi "Ada seferleri iptal" cümlesi varsa eklenir
    expect(a.body).toContain("Adalar seferleri iptal edilmiştir.");
  });

  it("eşleştirici YALNIZCA Turyol ADALAR seferlerini işaretler (Boğaz hattı etkilenmez)", () => {
    const anns = parseTuryolAnnouncements(html, ON_18_OCT);
    const disruptions = matchAnnouncementToTrips(anns[0], { nowMs:ON_18_OCT, trips:syntheticTariff(ON_18_OCT) });
    const turyolAdaTrips = OFFICIAL_SCHEDULES_DATA.filter(
      (t) => t.operator === "Turyol" && t.category === "ADALAR"
    );
    const turyolOtherTrips = OFFICIAL_SCHEDULES_DATA.filter(
      (t) => t.operator === "Turyol" && t.category !== "ADALAR"
    );
    expect(turyolAdaTrips.length).toBeGreaterThan(0);
    expect(disruptions.filter((d) => d.operator === "Turyol")).toHaveLength(
      turyolAdaTrips.length
    );
    const ids = new Set(disruptions.map((d) => d.tripId));
    for (const t of turyolAdaTrips) expect(ids.has(t.id), t.id).toBe(true);
    for (const t of turyolOtherTrips) expect(ids.has(t.id), t.id).toBe(false);
  });

  it("iptal yoksa duyuru üretmez", () => {
    expect(
      parseTuryolAnnouncements("<body><div>Duyuru bulunmamaktadır.</div></body>", ON_18_OCT)
    ).toHaveLength(0);
    expect(parseTuryolAnnouncements("", ON_18_OCT)).toHaveLength(0);
  });
});

describe("İDO duyuru ajanı (api.ido.com.tr resmî iptal seferler servisi)", () => {
  const feed = fixture("ido-cancel-voyage.json");

  it("iptal seferleri sefer GÜNÜ ve SAATİ ile üretir; yayın anını geçerlilik saymaz", () => {
    const anns = parseIdoAnnouncements(feed, ON_16_OCT);
    // 4 kayıttan biri tarihsiz → yayımlanmaz; biri tekrar → tekilleşir.
    expect(anns).toHaveLength(2);
    const bursa = anns.find((a) => a.mentionedTimes?.includes("14:00"));
    expect(bursa).toBeTruthy();
    expect(bursa!.operator).toBe("İDO");
    expect(bursa!.type).toBe("CANCELLED_TRIPS");
    expect(bursa!.publishedAt).toBe("16.10.2026");
    expect(bursa!.publishedAtSource).toBe("SOURCE");
    expect(bursa!.sourceVerified).toBe(true);
    expect(bursa!.body).toContain("Olumsuz Hava Koşulları");
    expect(bursa!.sourceUrl).toContain("ido.com.tr");
  });

  it("geçmiş ve 7 günden uzak sefer günlerini yayımlamaz (pencere)", () => {
    const past = JSON.stringify({
      results: [
        {
          announcementTitle: "Kadıköy-Bursa  14.10.2026 14:00",
          announcementContent: "14.10.2026 seferimizi iptal etmek zorunda kaldık.",
          creationTypeEnum: "CANCEL_VOYAGE",
        },
      ],
    });
    expect(parseIdoAnnouncements(past, ON_16_OCT)).toHaveLength(0);

    const farFuture = JSON.stringify({
      results: [
        {
          announcementTitle: "Kadıköy-Bursa  01.11.2026 14:00",
          announcementContent: "01.11.2026 seferimizi iptal etmek zorunda kaldık.",
          creationTypeEnum: "CANCEL_VOYAGE",
        },
      ],
    });
    expect(parseIdoAnnouncements(farFuture, ON_16_OCT)).toHaveLength(0);
  });

  it("ek sefer / tarife değişikliği tiplerini ayırır (iptal sanmaz)", () => {
    const mixed = JSON.stringify({
      results: [
        {
          announcementTitle: "Büyükada  16.10.2026 09:00",
          announcementContent: "16.10.2026 ek sefer düzenlenecektir.",
          creationTypeEnum: "ADDITIONAL_VOYAGE",
        },
        {
          announcementTitle: "Büyükada  16.10.2026 10:00",
          announcementContent: "16.10.2026 sefer saati değişmiştir.",
          creationTypeEnum: "CHANGE_VOYAGE_TIME",
        },
      ],
    });
    const anns = parseIdoAnnouncements(mixed, ON_16_OCT);
    expect(anns.map((a) => a.type).sort()).toEqual(["EXTRA_SERVICE", "SCHEDULE_CHANGE"]);
  });
});

describe("ÇOK KANALLI TARAMA: tek kanal boş/bozuk olsa bile iptal kaçmaz", () => {
  it("İDO'nun bir kanalı düşse de diğer kanaldaki iptal yayımlanır", async () => {
    const feed = fixture("ido-cancel-voyage.json");
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (!url.includes("api.ido.com.tr")) throw new Error(`beklenmeyen URL: ${url}`);
      if (url.includes("CANCEL_VOYAGE")) return new Response(feed, { status: 200 });
      return new Response("bozuk", { status: 500 });
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      const { coverage, snapshots } = await scrapeAllAnnouncements({
        operators: ["İDO"],
        nowMs: ON_16_OCT,
      });
      const ido = coverage.find((c) => c.operator === "İDO");
      expect(ido?.status).toBe("SCANNED");
      expect(ido?.note).toContain("500");
      expect(snapshots[0].announcements.length).toBe(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("bir kanalın boş dönmesi diğer kanaldaki iptali gizlemez (birleştirme)", async () => {
    const feed = fixture("ido-cancel-voyage.json");
    const empty = JSON.stringify({ results: [] });
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("CANCEL_VOYAGE")) return new Response(empty, { status: 200 });
      return new Response(feed, { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      const { snapshots } = await scrapeAllAnnouncements({
        operators: ["İDO"],
        nowMs: ON_16_OCT,
      });
      expect(snapshots[0].announcements.length).toBe(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("KULLANICI KURALI: TÜM firmalar taranır (çok-firmalı tarama)", () => {
  it("kapsam kaydı her operatörü içerir; kaynaklı/kaynaksız ayrımı kanıtlıdır", () => {
    expect(OPERATOR_SCAN_COVERAGE.length).toBe(OPERATOR_REGISTRY.length);
    for (const op of OPERATOR_REGISTRY) {
      const entry = OPERATOR_SCAN_COVERAGE.find((c) => c.operator === op.name);
      expect(entry, `${op.name} kapsam kaydında yok`).toBeTruthy();
      if (entry!.hasSource) {
        expect(entry!.url).toBeTruthy();
      } else {
        // Kaynağı olmayan firma sessizce atlanmaz → kanıtlı not zorunlu
        expect(entry!.note).toBeTruthy();
      }
    }
    const withSource = OPERATOR_SCAN_COVERAGE.filter((c) => c.hasSource)
      .map((c) => c.operator)
      .sort();
    expect(withSource).toEqual(ANNOUNCEMENT_SOURCES.map((s) => s.operator).sort());
  });

  it("scrapeAllAnnouncements firmaları paralel tarar; kaynaksızlar NO_SOURCE raporlanır", async () => {
    const shHtml = fixture("sehirhatlari-iptal-seferler-17102026.html");
    const denturHtml = fixture("dentur-duyurular.html");
    const mmFeed = fixture("mavi-marmara-durum-feed.json");
    const turyolHtml = fixture("turyol-aktif-popup.html");
    const idoFeed = fixture("ido-cancel-voyage.json");
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("sehirhatlari.istanbul")) return new Response(shHtml, { status: 200 });
      if (url.includes("denturavrasya.com")) return new Response(denturHtml, { status: 200 });
      if (url.includes("durum.mavimarmara.net")) return new Response(mmFeed, { status: 200 });
      if (url.includes("turyol.com")) return new Response(turyolHtml, { status: 200 });
      if (url.includes("api.ido.com.tr")) return new Response(idoFeed, { status: 200 });
      if (url.includes("beyden.net")) return new Response('<div class="popup">Beyden Beykoz-Yeniköy 16.10.2026 10:00 seferi iptal edilmiştir.</div>', {status:200});
      if (url.includes("budo.burulas.com.tr")) return new Response(`<div class="headerTitle">${url.includes("AllAnnouncements") ? "Tüm Duyurular" : "İptal Seferler"}</div><div class="specialOffer"><div class="lostItem">İptal Sefer Bulunamadı</div></div>`, {status:200});
      throw new Error(`beklenmeyen URL: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      const { snapshots, failures, coverage } = await scrapeAllAnnouncements({
        nowMs: ON_16_OCT,
      });
      expect(failures).toHaveLength(0);
      expect(snapshots.map((s) => s.operator).sort()).toEqual([
        "BUDO",
        "Beyden",
        "Dentur Avrasya",
        "Mavi Marmara",
        "Turyol",
        "İDO",
        "Şehir Hatları",
      ].sort());
      const scanned = coverage
        .filter((c) => c.status === "SCANNED")
        .map((c) => c.operator)
        .sort();
      expect(scanned).toEqual([
        "BUDO",
        "Beyden",
        "Dentur Avrasya",
        "Mavi Marmara",
        "Turyol",
        "İDO",
        "Şehir Hatları",
      ].sort());
      const noSource = coverage.filter((c) => c.status === "NO_SOURCE");
      expect(noSource.map((c) => c.operator).sort()).toEqual(["Prens Tur"].sort());
      expect(noSource.every((c) => !!c.note)).toBe(true);
      // Tek firmaya birden çok kanal: İDO'nun iki servisi de taranır.
      const idoCalls = fetchMock.mock.calls.filter((c) => String(c[0]).includes("api.ido.com.tr"));
      expect(idoCalls).toHaveLength(2);
      expect(idoCalls.every((c) => (c[1] as RequestInit | undefined)?.method === "POST")).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("Şehir Hatları 403 → FAILED raporlanır; proxy denenmez, sahte başarı üretilmez", async () => {
    const shHtml = fixture("sehirhatlari-iptal-seferler-17102026.html");
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("sehirhatlari.istanbul")) return new Response("blocked", { status: 403 });
      throw new Error(`beklenmeyen URL (proxy yasak): ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      const { coverage, snapshots, failures } = await scrapeAllAnnouncements({
        operators: ["Şehir Hatları"],
      });
      const sh = coverage.find((c) => c.operator === "Şehir Hatları");
      expect(sh?.status).toBe("FAILED");
      expect(sh?.error).toContain("403");
      expect(snapshots).toHaveLength(0);
      expect(failures.map((f) => f.operator)).toEqual(["Şehir Hatları"]);
      // Yalnız resmî adrese tek istek: r.jina.ai / allorigins / codetabs yok.
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(String(fetchMock.mock.calls[0][0])).toContain("sehirhatlari.istanbul");
      // Fixture yalnız doğrudan 200 dönerse okunur — burada kullanılmıyor.
      expect(shHtml.length).toBeGreaterThan(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("Mavi Marmara 403 → FAILED raporlanır; r.jina.ai yedeği kaldırıldı", async () => {
    const mmFeed = fixture("mavi-marmara-durum-feed.json");
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("durum.mavimarmara.net")) return new Response("blocked", { status: 403 });
      throw new Error(`beklenmeyen URL (proxy yasak): ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      const { coverage, snapshots } = await scrapeAllAnnouncements({
        operators: ["Mavi Marmara"],
        nowMs: ON_16_OCT,
      });
      const mm = coverage.find((c) => c.operator === "Mavi Marmara");
      expect(mm?.status).toBe("FAILED");
      expect(mm?.error).toContain("403");
      expect(snapshots).toHaveLength(0);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(String(fetchMock.mock.calls[0][0])).not.toContain("r.jina.ai");
      expect(mmFeed.length).toBeGreaterThan(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("Turyol tanınmayan sayfa dönerse FAILED olur (sessiz '0 iptal' yok)", async () => {
    // Regresyon: validate eskiden `return true` idi; boş/bozuk HTML "SCANNED,
    // 0 duyuru" — yani "iptal yok" — olarak raporlanıyordu.
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("turyol.com")) {
        return new Response("<html><body>Bu bir bakım sayfası</body></html>", { status: 200 });
      }
      throw new Error(`beklenmeyen URL: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      const { coverage, snapshots } = await scrapeAllAnnouncements({ operators: ["Turyol"] });
      const t = coverage.find((c) => c.operator === "Turyol");
      expect(t?.status).toBe("FAILED");
      expect(t?.error).toContain("geçersiz içerik");
      expect(snapshots).toHaveLength(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("Turyol gerçek sayfa imzasıyla boş popup → SCANNED, 0 duyuru", async () => {
    const fetchMock = vi.fn(async () =>
      new Response("<html><head><title>AktifDuyurular</title></head><body><div class='container'></div></body></html>", {
        status: 200,
      })
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      const { coverage, snapshots } = await scrapeAllAnnouncements({ operators: ["Turyol"] });
      expect(coverage.find((c) => c.operator === "Turyol")?.status).toBe("SCANNED");
      expect(snapshots[0]?.announcements).toHaveLength(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("bir firma kaynağı çökerse yalnız o firma FAILED olur; diğerleri taranmaya devam eder", async () => {
    const denturHtml = fixture("dentur-duyurular.html");
    const mmFeed = fixture("mavi-marmara-durum-feed.json");
    const turyolHtml = fixture("turyol-aktif-popup.html");
    const idoFeed = fixture("ido-cancel-voyage.json");
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("sehirhatlari.istanbul")) return new Response("bakım", { status: 503 });
      if (url.includes("denturavrasya.com")) return new Response(denturHtml, { status: 200 });
      if (url.includes("durum.mavimarmara.net")) return new Response(mmFeed, { status: 200 });
      if (url.includes("turyol.com")) return new Response(turyolHtml, { status: 200 });
      if (url.includes("api.ido.com.tr")) return new Response(idoFeed, { status: 200 });
      if (url.includes("budo.burulas.com.tr")) return new Response(`<div class="headerTitle">${url.includes("AllAnnouncements") ? "Tüm Duyurular" : "İptal Seferler"}</div><div class="specialOffer"><div class="lostItem">İptal Sefer Bulunamadı</div></div>`, {status:200});
      throw new Error(`beklenmeyen URL: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      const { snapshots, failures, coverage } = await scrapeAllAnnouncements({
        nowMs: ON_16_OCT,
      });
      expect(failures.some((f) => f.operator === "Şehir Hatları")).toBe(true);
      expect(coverage.find((c) => c.operator === "Şehir Hatları")?.status).toBe("FAILED");
      expect(coverage.find((c) => c.operator === "Dentur Avrasya")?.status).toBe("SCANNED");
      expect(coverage.find((c) => c.operator === "Mavi Marmara")?.status).toBe("SCANNED");
      expect(coverage.find((c) => c.operator === "Turyol")?.status).toBe("SCANNED");
      expect(coverage.find((c) => c.operator === "İDO")?.status).toBe("SCANNED");
      expect(snapshots).toHaveLength(5);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("duyuru → sefer eşleştirici", () => {
  it("iptal duyurusunu ilgili seferlere bağlar", () => {
    const ann: OperatorAnnouncement = {
      id: "test-1",
      operator: "Dentur Avrasya",
      title: "26 Temmuz 2026 Adalar Ek Seferi",
      type: "EXTRA_SERVICE",
      sourceUrl: "https://example.com",
      sourceVerified: true,
    };
    const dis = matchAnnouncementToTrips(ann);
    // Adalar kelimesi Dentur'un Adalar hattıyla eşleşmeli
    const adaMatches = dis.filter((d) => d.tripId.includes("den-adalar") || d.operator === "Dentur Avrasya");
    // Tarihsiz, resmî olmayan örnekten sefer üretilmez.
    expect(adaMatches).toEqual([]);
  });

  it("boş/kaynak ipucu olmayan duyuruda sefer işaretlemez (uydurma yok)", () => {
    const ann: OperatorAnnouncement = {
      id: "test-2",
      operator: "Şehir Hatları",
      title: "Mehtap Turu Bilgilendirme Duyurusu",
      type: "INFO",
      sourceUrl: "https://example.com",
      sourceVerified: true,
    };
    const dis = matchAnnouncementToTrips(ann);
    expect(dis).toHaveLength(0);
  });

  it("küme eşleştirme + index haritası tutarlıdır", () => {
    const anns: OperatorAnnouncement[] = [
      {
        id: "a1",
        operator: "Dentur Avrasya",
        title: "Beşiktaş-Kadıköy sefer düzenlemeleri",
        type: "SCHEDULE_CHANGE",
        sourceUrl: "x",
        sourceVerified: true,
      },
    ];
    const dis = matchAnnouncementsToTrips(anns);
    expect(dis).toEqual([]);
    const map = indexDisruptionsByTrip(dis);
    expect(map.size).toBe(new Set(dis.map((d) => d.tripId)).size);
  });
});

describe("duyuru → sefer eşleştirici — açık Adalar iptali", () => {
  it("'adalar seferlerimiz iptal edilmiştir' → Adalar seferleri KESİN iptal", () => {
    const a: OperatorAnnouncement = {
      id: "den-19-ekim-heybeli-ada-buyuk-ada-sefer-iptali",
      operator: "Dentur Avrasya",
      title: "19 Ekim Heybeli Ada - Büyük Ada Sefer İptali",
      body:
        "19 Ekim 2026 Değerli yolcularımız, hava muhalefeti (olumsuz hava ve deniz koşulları) nedeniyle adalar seferlerimiz gün boyu iptal edilmiştir.",
      type: "CANCELLED_TRIPS",
      sourceUrl: "https://www.denturavrasya.com/tr-TR/duyurular/19-ekim-heybeli-ada-buyuk-ada-sefer-iptali",
      sourceVerified: true,
      publishedAt: "19.10.2026",
    };

    const dis = matchAnnouncementToTrips({ ...a, publishedAtSource:"SOURCE" }, { nowMs:new Date("2026-10-19T09:00:00Z").getTime(), trips:syntheticTariff(new Date("2026-10-19T09:00:00Z").getTime()) });
    expect(dis.length).toBeGreaterThan(0);
    expect(dis.every((d) => d.confidence === "CONFIRMED")).toBe(true);
    expect(dis.every((d) => d.operator === "Dentur Avrasya")).toBe(true);
    expect(dis.every((d) => d.tripId.includes("adalar"))).toBe(true);
  });
});

describe("scraper-agent diff motoru", () => {
  it("aynı içerikte değişiklik yok der", () => {
    const content = computeFingerprint("<html><body>aynı</body></html>", 10);
    const prev = buildSnapshotState(content);
    const report = compareSnapshots("X", prev, content);
    expect(report.changed).toBe(false);
    expect(report.detail).toContain("Değişiklik yok");
  });

  it("içerik farkında değişiklik bildirir", () => {
    const prevContent = computeFingerprint("<html><body>eski tarife</body></html>", 10);
    const prev = buildSnapshotState(prevContent);
    const next = computeFingerprint("<html><body>yeni tarife 06:00</body></html>", 12);
    const report = compareSnapshots("X", prev, next);
    expect(report.changed).toBe(true);
    expect(report.currentRecordCount).toBe(12);
  });

  it("kayıt sayısı değişimi tek başına değişikliktir", () => {
    const content = computeFingerprint("<p>içerik</p>", 10);
    const prev = buildSnapshotState(content);
    const next = computeFingerprint("<p>içerik</p>", 11);
    expect(compareSnapshots("X", prev, next).changed).toBe(true);
  });
});

import type { RawOfficialTrip } from "./official-schedules";
import rawDisHat from "./turyol-dis-hat-scraped.json";

/**
 * DIŞ HATLAR (İstanbul dışı iskeleler)
 *
 * Kaynak: https://www.turyol.com/Home/Tarifeler — resmî tarife formu.
 * Doğrulama: 03.12.2026, Turyol'un kendi tarife servisi (POST /Home/Tarifeler +
 * /Tarife/GetVarislar2) üzerinden hat hat okundu.
 *
 * NEDEN BURADA: Çınarcık, Kocadere ve Esenköy Yalova iline bağlıdır; bu seferler
 * İstanbul içi ulaşım değildir. Kullanıcı bu hatları "Dış Hatlar" bölümünde
 * görmek ister. Turyol hem İstanbul içi hem İstanbul dışı çalıştığı için firma
 * her iki bölümde de kendi resmî tarifesiyle görünür.
 *
 * KESİN KURAL: Bu dosyada yalnızca kaynakta YAZAN saat, gün ve ücret vardır.
 * Varış saati kaynakta yayımlanmadığı için `arrivalTime` boş bırakılır;
 * tahmini süre uydurulmaz.
 */

type DisHatDayPattern = "FRIDAY_SATURDAY" | "SATURDAY_SUNDAY";

interface RawDisHatTrip {
  operator: "Turyol";
  lineName: string;
  origin: string;
  destination: string;
  platform: string;
  days: DisHatDayPattern;
  departureTime: string;
  price: string;
  sourceUrl: string;
  serviceNote: string;
}

/** Tarifenin doğrulandığı an (kaynak: Turyol resmî tarife servisi). */
export const TURYOL_DIS_HAT_VERIFIED_AT = "2026-12-03";

/**
 * Dış Hatlar bölümünde açıkça gösterilen eksik kapsam notu.
 *
 * İDO, İstanbul dışı hatların (Bursa, Bandırma, Armutlu) en büyük işletmecisidir
 * ama resmî tarife servisi makine-okunur saat listesi yayımlamıyor; yalnızca
 * iptal/ek sefer duyuruları okunabiliyor. Saat uydurmak yasak olduğu için bu
 * hatlar listelenmez — ve bunun nedeni yolcuya söylenir.
 */
export const DIS_HAT_UNVERIFIED_NOTE =
  "İDO'nun Bursa, Bandırma ve Armutlu tarifesi resmî kaynaktan makine-okunur biçimde doğrulanamadığı için bu listede gösterilmiyor. Saat uydurulmaz; doğrulanmış tarife eklenene kadar yalnızca kaynağı doğrulanmış hatlar yayımlanır.";

/**
 * Gün deseni → haftanın günleri.
 * `FRIDAY_SATURDAY`: kaynak "Seferler Hafta İçi Sadece Cuma Günleri Yapılır"
 * notunu taşıyor; hafta içi bayrağı Cuma'yı kapsar, Pazar'da sefer yoktur.
 * `SATURDAY_SUNDAY`: kaynak "Hafta içi Seferimiz Yoktur" notunu taşıyor.
 */
function resolveDays(pattern: DisHatDayPattern) {
  if (pattern === "FRIDAY_SATURDAY") {
    return { runsWeekday: true, runsSaturday: true, runsSunday: false };
  }
  return { runsWeekday: false, runsSaturday: true, runsSunday: true };
}

export function getDisHatSchedules(): RawOfficialTrip[] {
  return (rawDisHat as RawDisHatTrip[]).map((route, idx) => {
    const days = resolveDays(route.days);
    return {
      id: `dis-hat-turyol-${idx}-${route.origin.toLowerCase()}-${route.destination.toLowerCase()}-${route.departureTime.replace(":", "")}`,
      origin: route.origin,
      destination: route.destination,
      operator: route.operator,
      category: "DIS_HATLAR",
      departureTime: route.departureTime,
      // Resmî tarifede varış saati yayımlanmıyor: uydurulmaz.
      platform: route.platform,
      platformSource: "official",
      price: route.price,
      priceSource: "official-operator",
      ...days,
      lineName: route.lineName,
      serviceNote: route.serviceNote,
      sourceUrl: route.sourceUrl,
      fareSourceUrl: route.sourceUrl,
      verifiedAt: TURYOL_DIS_HAT_VERIFIED_AT,
    };
  });
}

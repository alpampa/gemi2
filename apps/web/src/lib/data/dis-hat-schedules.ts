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

interface RawDisHatTrip {
  operator: "Turyol";
  lineName: string;
  origin: string;
  destination: string;
  platform: string;
  /** Resmî tarifede yazılı günler (1=Pazartesi … 7=Pazar). */
  days: number[];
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

const TR_DAY_NAMES = [
  "",
  "Pazartesi",
  "Salı",
  "Çarşamba",
  "Perşembe",
  "Cuma",
  "Cumartesi",
  "Pazar",
] as const;

function formatDayList(days: number[]): string {
  const names = [...new Set(days)].sort((a, b) => a - b).map((d) => TR_DAY_NAMES[d]);
  return names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} ve ${names[names.length - 1]}`;
}

/**
 * Dış Hatlar boş göründüğünde yolcuya nedenini söyleyen metin.
 *
 * Günler elle yazılmaz: kaynak verisinden (`runsOnWeekdays`) türetilir. Böylece
 * tarife değiştiğinde metin de kendiliğinden doğru kalır.
 */
export const DIS_HAT_DAY_HINT = (() => {
  const trips = rawDisHat as RawDisHatTrip[];
  const istanbulPiers = new Set(["Eminönü", "Kadıköy", "Karaköy", "Üsküdar"]);
  const outbound = trips.filter((t) => istanbulPiers.has(t.origin));
  const inbound = trips.filter((t) => !istanbulPiers.has(t.origin));

  const daySet = (list: RawDisHatTrip[]) => list.flatMap((t) => t.days);

  const parts: string[] = [];
  if (outbound.length > 0) parts.push(`İstanbul'dan kalkışlar ${formatDayList(daySet(outbound))}`);
  if (inbound.length > 0) parts.push(`dönüşler ${formatDayList(daySet(inbound))}`);
  return `Doğrulanmış dış hat tarifesi: ${parts.join(", ")}. Seçili gün bu seferler yok — uydurma sefer gösterilmez.`;
})();

/**
 * Gün listesi → gün bayrakları.
 *
 * Günler veride AÇIKÇA yazılı (kaynak notundan okunmuş). "Hafta içi true"
 * demek Pazartesi'den Cuma'ya her gün gösterip yolcuyu yanıltırdı; bu yüzden
 * asıl doğru alan `runsOnWeekdays`, bayraklar ondan türetilir.
 */
function resolveDays(days: number[]): {
  runsOnWeekdays: number[];
  runsWeekday: boolean;
  runsSaturday: boolean;
  runsSunday: boolean;
} {
  return {
    runsOnWeekdays: days,
    runsWeekday: days.some((d) => d >= 1 && d <= 5),
    runsSaturday: days.includes(6),
    runsSunday: days.includes(7),
  };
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

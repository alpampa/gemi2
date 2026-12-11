import { normalizePierName, ISTANBUL_PIERS } from "@/lib/data/piers";

/** Sefer listesi kategori seçimi (İstanbul içi + İstanbul dışı). */
export type TripCategory = "IC_HATLAR" | "ADALAR" | "BOGAZ" | "DIS_HATLAR";
export type TripCategoryFilter = TripCategory | "ALL";

/** Kategorisi kaynakta yazılı olan seferler için tek doğru kaynak `category`. */
export interface ClassifiableTrip {
  origin: string;
  destination: string;
  category?: TripCategory;
}

/**
 * Seferin bir kategoriye girip girmediğini belirler.
 *
 * NEDEN KAYNAK KATEGORİSİ ÖNCE GELİR: Adalar/Boğaz ayrımı eskiden yalnızca
 * iskele adına bakılarak (ada mı değil mi) yapılıyordu. İstanbul dışı hatlar
 * (Çınarcık, Kocadere, Esenköy, Bursa…) bu kurala göre yanlışlıkla "Boğaz"
 * sayılıyordu. Kaynakta `category` yazılıysa o kullanılır; yazılı değilse
 * eski ada-adı sezgisi korunur.
 */
export function tripMatchesCategory(
  trip: ClassifiableTrip,
  category: TripCategoryFilter
): boolean {
  const resolved = classifyTrip(trip);
  return Boolean(resolved) && (category === "ALL" || resolved === category);
}

// Coğrafi kapsam sözlüğü; bu adlar yeni sefer veya saat üretmez.
const EXTERNAL = new Set(["Yalova", "Çınarcık", "Kocadere", "Esenköy", "Armutlu", "Armutlu İhlas", "Mudanya", "Bursa", "Bandırma", "Avşa", "Avşa Adası", "Marmara Adası", "Erdek", "Tekirdağ", "Tavşanlı", "Eskihisar"]);
const ISLANDS = new Set(["Büyükada", "Heybeliada", "Kınalıada", "Burgazada", "Sedef Adası"]);
const BOSPHORUS = new Set(["Ortaköy", "Arnavutköy", "Bebek", "Emirgan", "İstinye", "Büyükdere", "Sarıyer", "Çengelköy", "Kandilli", "Anadoluhisarı", "Kanlıca", "Çubuklu", "Paşabahçe", "Beykoz", "Yeniköy", "Rumeli Kavağı", "Anadolu Kavağı", "Aşiyan", "Küçüksu", "Kuzguncuk", "Beylerbeyi", "Poyraz", "İstinye (Arabalı)", "Çubuklu (Arabalı)"]);
const OTHER_ISTANBUL = new Set(["Pendik", "Pendik İDO", "Tuzla", "Tuzla İDO", "Harem", "Sirkeci", "Yeniköy", "Ayvansaray", "Balat", "Eyüpsultan", "Fener", "Hasköy", "Kasımpaşa", "Sütlüce", "Barbaros Hayrettin Paşa"]);
const isIstanbul = (pier: string) => Boolean(ISTANBUL_PIERS[pier]) || BOSPHORUS.has(pier) || OTHER_ISTANBUL.has(pier) || ISLANDS.has(pier) || pier === "Kadıköy Metro" || pier === "Kadıköy Yeni";

/** Kaynak etiketi veya ara durak, kalkış ve son varışın önüne geçemez. */
export function classifyTrip(trip: ClassifiableTrip): TripCategory | undefined {
  const from = normalizePierName(trip.origin), to = normalizePierName(trip.destination);
  if (EXTERNAL.has(from) || EXTERNAL.has(to)) {
    return (EXTERNAL.has(from) && isIstanbul(to)) || (EXTERNAL.has(to) && isIstanbul(from)) ? "DIS_HATLAR" : undefined;
  }
  if (!isIstanbul(from) || !isIstanbul(to) || from === to) return undefined;
  if (ISLANDS.has(from) || ISLANDS.has(to)) return "ADALAR";
  return BOSPHORUS.has(from) || BOSPHORUS.has(to) ? "BOGAZ" : "IC_HATLAR";
}

import { isIslandRoute } from "@/lib/data/piers";

/** Sefer listesi kategori seçimi (İstanbul içi + İstanbul dışı). */
export type TripCategoryFilter = "ADALAR" | "BOGAZ" | "DIS_HATLAR" | "ALL";

/** Kategorisi kaynakta yazılı olan seferler için tek doğru kaynak `category`. */
export interface ClassifiableTrip {
  origin: string;
  destination: string;
  category?: "ADALAR" | "BOGAZ" | "DIS_HATLAR";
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
  if (category === "ALL") return true;
  if (trip.category) return trip.category === category;

  const island = isIslandRoute(trip.origin, trip.destination);
  if (category === "DIS_HATLAR") return false;
  return category === "ADALAR" ? island : !island;
}

/**
 * TARİFE LİSTESİ SIRALAMASI
 *
 * NEDEN AYRI MODÜL: "Tüm Gün" modunda liste 00:00'dan başlıyordu; saat 09:53'te
 * açan kullanıcı en üstte 01:20 (TAMAMLANDI) seferini görüyordu ve başlıkta
 * "Yaklaşan Sefer" yazdığı için bunu yaklaşan sanabiliyordu. Bu yanıltıcı
 * sunum, veri hatası kadar risklidir.
 *
 * KURAL: Tüm gün (tarife önizleme) modunda GEÇMİŞ seferler listenin başına
 * konmaz; önce yaklaşanlar gelir, geçmiş olanlar sonda kalır. Böylece ilk
 * görünen kayıt her zaman "şu andan sonrası"dır ve geçmiş kayıtlar
 * kaldırılmaz (tarife bütünlüğü korunur).
 *
 * Saf fonksiyon: React'ten bağımsız, takvimden bağımsız test edilebilir.
 */

export interface TimetableSortable {
  dyn: {
    /** Sefer kalkış anı geçti mi? (geçmiş sefer göstergesi) */
    isDeparted: boolean;
    /** "HH:MM" kalkış saati — aynı gün içi sıralama için */
    currentDepartureTime: string;
    /** Hedef ISO anı — canlı mod sıralaması için */
    currentTargetIso: string;
  };
}

/**
 * @param items sıralanacak seferler (değiştirilmez, yeni dizi döner)
 * @param timetableMode true → tüm gün tarifesi; false → canlı yaklaşan seferler
 */
export function sortTripsForDisplay<T extends TimetableSortable>(
  items: readonly T[],
  timetableMode: boolean,
): T[] {
  const copy = [...items];

  if (!timetableMode) {
    // Canlı mod: en yakın kalkış en üstte.
    return copy.sort((a, b) => {
      const byTarget = a.dyn.currentTargetIso.localeCompare(b.dyn.currentTargetIso);
      // Hedef anı aynıysa (nadir) saat ile kararlı sıralama.
      return byTarget !== 0 ? byTarget : a.dyn.currentDepartureTime.localeCompare(b.dyn.currentDepartureTime);
    });
  }

  // Tüm gün modu: geçmiş seferler sonda, kendi içlerinde saat sırası.
  return copy.sort((a, b) => {
    const aPast = a.dyn.isDeparted ? 1 : 0;
    const bPast = b.dyn.isDeparted ? 1 : 0;
    if (aPast !== bPast) return aPast - bPast;
    return a.dyn.currentDepartureTime.localeCompare(b.dyn.currentDepartureTime);
  });
}

/**
 * Liste başlığı için doğru etiket anahtarını seçer.
 *
 * Tüm gün modunda "Yaklaşan Sefer" denmez: liste geçmiş kayıtları da içerir.
 */
export function tripListLabelKey(timetableMode: boolean): "activeTrips" | "allDayTrips" {
  return timetableMode ? "allDayTrips" : "activeTrips";
}

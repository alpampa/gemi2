/** Kaynak metnini sınıflandırır. Çıkarım, sefer eşleştirmesinin kanıtı değildir. */
export type OperationalEffectKind =
  | "FULL_TRIP" | "TIME_RANGE" | "STOP_SKIP" | "ROUTE_CHANGE" | "ROUTE"
  | "SERVICE_SUSPENSION" | "RESUMED_SERVICE" | "ADDITIONAL_SERVICE"
  | "INFORMATION_ONLY" | "UNCERTAIN";

export function operationalText(value: string): string {
  return value.toLocaleLowerCase("tr-TR").normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i").replace(/\s+/g, " ").trim();
}

export function classifyOperationalEffect(value: string): OperationalEffectKind {
  const t = operationalText(value);
  // Bir metin hem eski iptali hem yeniden başlamayı anlatabilir. Birden çok
  // cümlede karışık etkileri otomatik olarak tek bir sefer kararına çevirmeyiz.
  if (/yeniden basla|tekrar basla|normale don|seferlerimiz baslamis|seferler baslamis/.test(t)) return "RESUMED_SERVICE";
  if (/iptal (?:sefer(?:imiz|lerimiz|ler)? )?(?:yok|bulunma)|iptal edilmem|iptal degil|kontrollu.*devam|seferler.*devam etmektedir/.test(t)) return "INFORMATION_ONLY";
  if (/ugranmay|ugramayacak|ugrama(?:si|lari|larimiz).{0,60}iptal|ugrak.{0,60}iptal/.test(t)) return "STOP_SKIP";
  if (/guzergah.*degis|rota.*degis/.test(t)) return "ROUTE_CHANGE";
  if (/ek sefer|ilave sefer/.test(t)) return "ADDITIONAL_SERVICE";
  if (/gecici.*durdur|seferler.*durdur|seferler.*as kiya|seferler.*askiya/.test(t)) return "SERVICE_SUSPENSION";
  if (/iptal|yapilmayacak|yapilamamakta/.test(t)) {
    const times = t.match(/\b(?:[01]\d|2[0-3]):[0-5]\d\b/g) ?? [];
    if (times.length >= 2 && /arasinda|arasi|saatleri aras|itibaren.*kadar/.test(t)) return "TIME_RANGE";
    return times.length ? "FULL_TRIP" : "ROUTE";
  }
  if (/saat.*degis|tarife.*degis|sefer.*duzenle/.test(t)) return "ROUTE_CHANGE";
  return "UNCERTAIN";
}

export function isWholeTripCancellation(kind: OperationalEffectKind): boolean {
  return ["FULL_TRIP", "TIME_RANGE", "ROUTE", "SERVICE_SUSPENSION"].includes(kind);
}

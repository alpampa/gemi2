/**
 * FİRMA SLUG EŞLEMESİ
 *
 * `/iptaller/<slug>` adresini firmaya bağlar. Slug, firmanın görünen adından
 * deterministik olarak üretilir (Türkçe harf katlama) — elle tutulan ikinci bir
 * liste yoktur, yeni firma eklendiğinde slug da kendiliğinden oluşur.
 *
 * UYDURMA YOK: bilinmeyen bir slug için uydurma firma döndürülmez, `undefined`
 * döner ve sayfa 404 verir.
 */

import {
  OPERATOR_REGISTRY,
  type OperatorRecord,
} from "@/lib/data/operator-registry";

/** Türkçe/ASCII dışı harfleri ASCII karşılığına indirger. */
const ASCII_FOLD: Record<string, string> = {
  ç: "c",
  Ç: "c",
  ğ: "g",
  Ğ: "g",
  ı: "i",
  I: "i",
  İ: "i",
  ö: "o",
  Ö: "o",
  ş: "s",
  Ş: "s",
  ü: "u",
  Ü: "u",
  â: "a",
  Â: "a",
  î: "i",
  Î: "i",
  û: "u",
  Û: "u",
};

/**
 * Görünen adı URL parçasına çevirir: "Şehir Hatları" → "sehir-hatlari".
 * Boş/yalnızca simge adlarında boş string döner (çağıran taraf kontrol eder).
 */
export function operatorSlug(name: string): string {
  return name
    .trim()
    .replace(/[çÇğĞıIİöÖşŞüÜâÂîÎûÛ]/g, (ch) => ASCII_FOLD[ch] ?? ch)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Slug → firma kaydı. Hem görünen ad hem kısa ad denenir; böylece
 * `/iptaller/dentur` ve `/iptaller/dentur-avrasya` aynı firmaya gider.
 */
export function findOperatorBySlug(slug: string): OperatorRecord | undefined {
  const target = operatorSlug(slug);
  if (!target) return undefined;
  return OPERATOR_REGISTRY.find(
    (record) =>
      operatorSlug(record.name) === target ||
      operatorSlug(record.shortName) === target
  );
}

/** Firmanın uygulama içi iptal detay adresi. */
export function operatorDetailHref(operator: string): string {
  return `/iptaller/${operatorSlug(operator)}`;
}

/** Firmanın slug'ı bilinen (kayıtlı) bir firmaya çözülüyor mu? */
export function isRegisteredOperator(operator: string): boolean {
  return findOperatorBySlug(operatorSlug(operator)) !== undefined;
}

/**
 * i18n YAPILANDIRMASI (next-intl geçiş hazırlığı)
 *
 * NEDEN: Uygulama şu anda 5 dilli sözlüğü `useLanguageStore` içinde elle
 * taşıyor (70 anahtar). next-intl'e geçiş kademeli yapılacak: önce mesaj
 * dosyaları ve dil/yön tek kaynağı, sonra provider ve rota segmenti.
 *
 * TEK KAYNAK KURALI: Dil listesi, varsayılan dil ve RTL kararı burada tutulur.
 * `messages/*.json` dosyaları `useLanguageStore` sözlüğünden üretilir; iki
 * taraf ayrışırsa `i18n-messages` testi kırılır.
 *
 * NOT: next-intl paketi henüz kurulmadı. Geçiş planı: docs/I18N-MIGRATION.md
 */

export const LOCALES = ["tr", "en", "de", "ar", "ru"] as const;

export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "tr";

/** Sağdan sola yazılan diller. Yön kararı yalnız buradan verilir. */
const RTL_LOCALES: ReadonlySet<Locale> = new Set<Locale>(["ar"]);

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

export function directionFor(locale: Locale): "ltr" | "rtl" {
  return RTL_LOCALES.has(locale) ? "rtl" : "ltr";
}

/** `dir` özniteliği ve `lang` etiketi için güvenli çözümleme. */
export function resolveLocale(value: string | null | undefined): Locale {
  return isLocale(value) ? value : DEFAULT_LOCALE;
}

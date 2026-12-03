# i18n Geçiş Planı (next-intl hazırlığı)

Durum: **hazırlık tamamlandı, paket kurulmadı.**
Tarih: 03.12.2026

## Mevcut durum

- 5 dil: `tr`, `en`, `de`, `ar`, `ru`.
- Sözlük `src/store/useLanguageStore.ts` içinde 70 anahtar, elle tutuluyor.
- `t()` çağrısı 10 dosyada, ~60 kullanım.
- Dil değişince `PreferenceEffects` `<html lang>` ve `<html dir>` özniteliğini
  güncelliyor; `ar` için `dir="rtl"`.
- Çeviri anahtarı eksikse Türkçeye düşüyor (`t()` fallback).

## Bu adımda eklenenler

| Dosya | Amaç |
| --- | --- |
| `messages/{tr,en,de,ar,ru}.json` | 70 anahtarın dosya tabanlı kopyası; next-intl'in okuyacağı biçim. |
| `src/i18n/config.ts` | Dil listesi, varsayılan dil, `directionFor`, `resolveLocale` — tek kaynak. |
| `src/i18n/__tests__/i18n-messages.test.ts` | Anahtar eşitliği, boş çeviri yasağı, RTL kuralı, bilinmeyen dil testi. |

`messages/*.json` dosyaları `useLanguageStore` sözlüğünden üretildi; ikisi
ayrışırsa test kırılır. Kaynak gerçeği hâlâ `useLanguageStore`'dur.

## Neden next-intl henüz kurulmadı

- Yeni bağımlılık, rota yapısını (`app/[locale]/...`) ve middleware'i değiştirir.
- Mevcut 20 rota ve testler bu değişiklikten etkilenir; "hazırlık" kapsamında
  davranış değişikliği yapılmadı.
- Paket kurulmadan da mesaj dosyaları ve yön kararı doğrulanabilir durumda.

## Kademeli geçiş adımları

1. `next-intl` kur; `src/i18n/request.ts` içinde `getRequestConfig` ile
   `messages/<locale>.json` yükle.
2. `app/[locale]/layout.tsx` segmentini ekle; `generateStaticParams` ile
   `LOCALES` üret. Kök `/` isteğini `DEFAULT_LOCALE`e yönlendir.
3. `NextIntlClientProvider` ile istemci bileşenlerine mesajları ver.
4. `useLanguageStore.t()` çağrılarını kademeli olarak `useTranslations()`
   ile değiştir. Dil değiştirme `useLanguageStore` yerine
   `useRouter().replace(pathname, { locale })` olur.
5. `PreferenceEffects` yalnız yazı boyutu için kalır; `lang`/`dir` next-intl
   layout'undan gelir. `directionFor` tek kaynak olmaya devam eder.
6. Tüm `t()` çağrıları taşındıktan sonra `useLanguageStore` sözlüğü silinir;
   `messages/*.json` tek kaynak olur.

## Kural

- Çeviri uydurulmaz. Yeni anahtar eklenirken 5 dilde de karşılığı yazılmalı;
  eksikse test kırılır.
- Yön (`dir`) kararı yalnız `src/i18n/config.ts` içinden verilir.

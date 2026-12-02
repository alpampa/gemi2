# İptal Yönetimi — Mevcut Durum Analizi ve Uygulama Planı

Bu belge, "firma başına tek satır iptal duyurusu + uygulama içi detay sayfası"
geliştirmesinin Aşama 1 (analiz) ve Aşama 2 (tasarım) çıktısıdır.

Son güncelleme: **02.12.2026**

## 1. Mevcut sistem analizi (Aşama 1)

### 1.1 Teknoloji

| Katman | Teknoloji |
| --- | --- |
| Çatı | Next.js 16.4.5 (App Router, `params`/`searchParams` Promise) |
| UI | React 19, Tailwind, framer-motion, lucide-react |
| Durum | Zustand (`useAnnouncementStore`, `useAlarmStore`, `useFavoritesStore`) |
| Test | Vitest (birim), Playwright + axe (e2e/erişilebilirlik) |
| Veri | Repo içi JSON snapshot + canlı tarama + Vercel cron |

### 1.2 Duyuru veri akışı

```
resmî siteler ──► announcements-agent.ts (fetch + parser)
                        │
                        ├─► data-snapshots/announcements.json  (gecelik / yerel toplayıcı)
                        └─► live-scan-cache.ts (istek anında, 5 dk backoff)
                                    │
                        /api/announcements (route.ts)
                          · yalnız BUGÜN + publishedAtSource=SOURCE
                          · coverage[] (SCANNED / FAILED / NO_SOURCE, checkedAt)
                          · disruptions[] (matchAnnouncementsToTrips)
                                    │
                        useAnnouncementStore ──► UI
```

### 1.3 Ekrandaki mevcut sunum (kusurlar)

| # | Kusur | Kanıt |
| --- | --- | --- |
| K1 | İptal bilgisi **iki yerde** tekrar ediyor: üst kayan şerit + alt büyük kart. | Kullanıcı ekran görüntüsü (02.12.2026) |
| K2 | Alt kart firma başına **ayrı blok**; bir firmanın N duyurusu N blok kaplıyor. | `CancellationBoard.tsx` |
| K3 | Uzun duyuru metni tarife listesini ekran dışına itiyor. | Ekran görüntüsü: 3 firma ≈ 1.5 ekran |
| K4 | Uğrama iptali ile tam sefer iptali **görsel olarak ayrışmıyor**. | `TripDisruption.kind` yalnız `CANCELLED` |
| K5 | Firmaya tıklama yok → detay uygulama içinde açılmıyor. | `CancellationBoard` salt okunur |
| K6 | Alternatif sefer önerisi yok. | Kod aramasında bulunmuyor |
| K7 | Kayan şeritte aynı sefer hafta içi/hafta sonu varyantı olarak çift görünüyor. | 02.12.2026 Dentur 14:30 ×2 |

### 1.4 Korunacak sözleşmeler

- Yalnız `publishedAt === bugün` + `publishedAtSource === "SOURCE"` + gerçek iptal
  içeren duyuru yayımlanır (`route.ts`).
- Tarihi bilinmeyen kayıt damgalanmaz (`data-snapshot-store.ts`).
- Kaynağa erişilemezse "doğrulanamadı" gösterilir; "iptal yok" denmez.
- `UNCERTAIN` eşleşme yolcuya iptal diye sunulmaz.
- Erişilemeyen kaynak 5 dk backoff; yerel toplayıcı doğrulaması 120 dk geçerli.
- `boarding-deadline.ts` dokunulmaz.

### 1.5 Riskler

| Risk | Önlem |
| --- | --- |
| e2e `#cancelled-trips-heading` + kaydırılabilir grup iddiası | Yeni bileşende aynı id korunur; satırlar `MarqueeTicker` kullanır |
| Uydurma iptal | Yalnız kaynak metni + gerçek `TripDisruption`; türetilen etiket serbest metin üretmez |
| Filtre kaybı (detaydan dönüş) | Detay ayrı URL; geri tuşu tarayıcı geçmişi; ana ekran durumu Zustand'da kalır |
| Mobil taşma | Firma adı `shrink-0`, duyuru alanı `min-w-0 flex-1` |

## 2. Teknik tasarım (Aşama 2)

### 2.1 Yeni modüller

| Dosya | Sorumluluk |
| --- | --- |
| `src/lib/utils/cancellation-analysis.ts` | Duyuru maddesini **deterministik** sınıflandırma: `FULL_TRIP` / `ROUTE` / `STOP_SKIP` / `TIME_RANGE` / `ROUTE_CHANGE`; uğrama iptalinde iskele adı çıkarımı; firma bazlı satır modeli |
| `src/lib/utils/operator-slug.ts` | `operatorSlug()` / `findOperatorBySlug()` — URL ↔ firma eşlemesi (Türkçe harf katlama) |
| `src/components/announcements/OperatorCancellationRows.tsx` | Firma başına **tek satır**: sabit logo+ad, kayan duyuru, tıklanınca `/iptaller/[slug]` |
| `src/app/iptaller/[slug]/page.tsx` | Sunucu kabuğu; sefer listesini (alternatifler için) sunucuda yükler |
| `src/components/announcements/OperatorCancellationDetail.tsx` | Uygulama içi detay: tüm maddeler, eşleşen seferler, uğrama iptalleri, alternatifler, kaynak |

### 2.2 Veri modeli (mevcut tiplere ek)

```ts
type CancellationEffectKind =
  | "FULL_TRIP" | "ROUTE" | "STOP_SKIP" | "TIME_RANGE" | "ROUTE_CHANGE";

interface CancellationEffect {
  kind: CancellationEffectKind;
  text: string;              // kaynaktan birebir madde
  routeText?: string;        // "Rumeli Kavağı-Eminönü"
  skippedStops: string[];    // yalnız STOP_SKIP
  times: string[];           // maddede geçen HH:mm
  confidence: "CONFIRMED" | "UNCERTAIN";
}
```

Mevcut `TripDisruption` **değiştirilmez**; uğrama iptali ayrı katmanda
(`CancellationEffect`) tutulur ve sefer kartına `skippedStops` olarak geçirilir.
Böylece `route.ts` sözleşmesi ve e2e sözleşmesi bozulmaz.

### 2.3 Satır içerik kuralı (mükerrerlik önleme)

Bir firma satırında sırasıyla:

1. Bugünün tarifesinde karşılığı olan **kesin iptal edilmiş seferler**
   → `09:30 Beşiktaş → Büyükada İPTAL`
2. **Uğrama iptalleri** → `Emirgan uğraması iptal`
3. Yukarıdakiler yoksa **hat/rota düzeyi maddeler** → `Boğaz Turu`

Aynı metin (normalize) bir kez gösterilir. Üst duyuru bandı artık yalnız
iptal dışı duyuruları (tarife/ek sefer/bilgi) gösterir → K1 kapanır.

### 2.4 Değişecek dosyalar

- `src/components/announcements/CancellationBoard.tsx` → ana ekrandan kaldırılır
  (silinmez; detay bileşeni onun metin mantığını yeniden kullanır).
- `src/components/schedule/ScheduleListClient.tsx` → üst çift şerit kaldırılır,
  yeni satır bileşeni bağlanır, `skippedStops` karta geçirilir.
- `src/components/announcements/AnnouncementBanner.tsx` → iptal dışı duyurular.
- `src/components/schedule/ScheduleCard.tsx` → `skippedStops` rozeti.
- `src/app/iptaller/[slug]/page.tsx` (yeni).

### 2.5 Test planı

| Katman | Test |
| --- | --- |
| Birim | `cancellation-analysis.test.ts`: 02.12.2026 gerçek metni (**4 uğrama iptali + 3 hat düzeyi madde**), Turyol tam iptal, belirsiz metin → UNCERTAIN, saat çıkarımı |
| Birim | `operator-slug.test.ts`: Türkçe harf katlama, bilinmeyen slug |
| Birim | alternatif sefer seçimi: iptal edileni önermeme, ±180 dk, gerçek tarife |
| e2e | `pwa-a11y.spec.ts` mevcut iddiaları korunur (heading + kaydırılabilir grup) |
| Kapılar | vitest, tsc, lint, validate:data, next build |

## 3. Aşama 1 kanıt eki (üretim gözlemi, 02.12.2026)

Kaynak: `GET https://gemi2-one.vercel.app/api/announcements` (12:29 UTC) ve
aynı sürümün tarayıcıda ölçümü. Kod değişikliği yapılmadı; yalnız gözlem.

### 3.1 Yayımdaki duyurular

| Firma | Duyuru | Saat kaynağı | Kapsam |
| --- | --- | --- | --- |
| Şehir Hatları | "İptal Seferler — 02.12.2026" | `SOURCE` | Metin; 7 madde |
| Dentur Avrasya | "Heybeliada - Büyükada Sefer İptali" | `SOURCE` | 4 saat × 2 gün tipi |
| Turyol | "İptal Seferler — 02.12.2026" | `SOURCE` | Metin |

Şehir Hatları gövdesindeki 7 madde:

1. Rumeli Kavağı–Eminönü → **Emirgan uğraması**
2. Çengelköy–Kabataş → **Kuzguncuk uğraması**
3. Bostancı–Moda–Karaköy–Kabataş → **Moda uğraması**
4. Büyükada–Sedef Adası Hattı seferleri → hat düzeyi
5. Çengelköy–İstinye Ring → **Emirgan uğraması**
6. Boğaz Turu → hat düzeyi
7. Kısa Boğaz Turu → hat düzeyi

Yani **4 uğrama iptali + 3 hat düzeyi madde**. Uğrama iptalleri tam sefer
iptali sayılmamalı (K4'ün asıl kanıtı).

### 3.2 Ölçülen sunum kusurları

| Ölçüm | Değer | Anlam |
| --- | --- | --- |
| Üst duyuru bandı yüksekliği | 64 px | İptal metninin tamamını taşıyor |
| İptal kartı yüksekliği | 438 px | 3 firma için ekranın ~%63'ü |
| İlk sefer kartının başlangıcı | 826 px (vh = 700) | Sefer listesi ilk ekranda **görünmüyor** |
| Üst bant metni | 2 kez tekrar (banner içi çift kopya) | K1 doğrulandı |
| `/api/announcements` → `disruptions` | 8 kayıt, hepsi Dentur | Şehir Hatları iptalleri yapısal değil |
| Aynı Dentur saati | 09:30, 11:30, 14:30, 15:30 ×2 | K7 doğrulandı (hafta içi + hafta sonu) |

### 3.3 Kritik bulgu — uğrama iptali hiçbir yerde yapısal değil

`src/app/api/announcements/route.ts` (satır ~222):

```ts
.filter((d) => d.kind === "CANCELLED" && !fallbackOperators.has(d.operator))
```

Şehir Hatları bu turda `usedFallback = true` olduğu için **tüm** eşleşmeleri
atılıyor. Sonuç: Şehir Hatları'nın 4 uğrama iptali ve 3 hat iptali yalnızca
serbest metin olarak görünüyor; hiçbir sefer kartı işaretlenmiyor. Bu davranış
"şüpheli veriyi iptal diye gösterme" açısından doğru, ancak **uğrama iptali
katmanı** (STOP_SKIP) eklenmeden yolcu Emirgan/Kuzguncuk/Moda uğramalarının
iptal olduğunu sefer bazında göremez.

Tasarım kararı: fallback kapısı **kaldırılmayacak**; bunun yerine uğrama
iptalleri `TripDisruption` yerine ayrı `CancellationEffect` katmanında,
kaynak metni + doğrulama zamanı ile gösterilecek. Böylece "fallback = iptal
ilanı" riski doğmaz.

### 3.4 Altyapı gözlemleri (yeni aşamalar için kısıt)

- `apps/web/vercel.json` içinde tek cron var: `/api/cron/scan-announcements`,
  `5 21 * * *` (günde 1). Dakikalık `/api/cron/monitor` zamanlaması **yok**.
- `apps/web/.env.local` yalnız `VERCEL_OIDC_TOKEN` içeriyor; yerelde KV yok →
  `kv-store.ts` süreç-içi yedeğe düşer. Üretimde KV'nin tanımlı olup olmadığı
  bu depodan doğrulanamaz.
- Bu nedenle "sürekli izleme / kalıcı sağlık geçmişi" aşaması, önce çalışma
  zamanlaması (yerel Görev Zamanlayıcısı veya harici tetikleyici) kararına
  bağlıdır.

## 4. Uygulama sonucu (Aşama 3–4)

| İş | Durum | Kanıt |
| --- | --- | --- |
| Firma başına tek satır (`OperatorCancellationRows`) | Yapıldı | Logo + ad sabit (`shrink-0`), maddeler `MarqueeTicker` ile akıyor, satır `/iptaller/<slug>` bağlantısı |
| Kayan şerit tekrarı (K1) | Kapandı | `AnnouncementBanner` artık yalnızca iptal dışı duyuruları gösteriyor; aynı metin iki yerde yok |
| Uğrak ≠ tam sefer (K2) | Kapandı | `classifyCancellationItem` → `STOP_SKIP`; satırda "Emirgan uğraması iptal (hat)" biçimi |
| Eski `CancellationBoard` ikili sunumu | Kaldırıldı | `ScheduleListClient` yalnızca yeni satır bileşenini render ediyor (dosya silinmedi, artık kullanılmıyor) |
| Uygulama içi detay sayfası | Yapıldı | `/iptaller/[slug]` + `OperatorCancellationDetail`: sebep, tam iptaller + alternatif, uğrak iptalleri, hat maddeleri, belirsiz maddeler, kaynak |
| Alternatif sefer önerisi | Yapıldı | `findAlternativeTrips`: aynı firma + aynı iskele çifti, iptal edileni önermez, pencere 180 dk |
| İptal yoksa panel gizli | Yapıldı | `rows.length === 0` → `null`; boş başlık yok. Doğrulanamayan kaynak satırı "iptal yok" demez |
| Bölge adı geniş eşleşmesi (K7 yan etkisi) | Düzeltildi | "Boğaz Turu" artık güzergâhında Boğaz geçen 437 seferi işaretlemiyor; iptal dışı "Adalar Ek Seferi" eşleşmesi korundu |
| Kapılar | Geçti | vitest 371/371 (42 dosya), `tsc --noEmit` 0 hata, lint 0 error, `next build` başarılı, playwright axe 18/18 (chromium + pixel-7 + iphone-13) |

Ölçüm (aynı gün, 700 px yükseklik): iptal paneli 290–415 px aralığında; ilk sefer kartı 449 px'te başlıyor (önce 826 px idi). Panel 64 px bant + 438 px kart yerine 125 px yüksekliğinde üç firma satırı.

# Şehir Hatları iptal verisi — resmî kanal incelemesi ve talep metni

Bu belge, "Şehir Hatları iptal seferleri neden görünmüyor?" sorusunun
resmî veri kaynağı tarafını kayda geçirir. Amaç suçlu aramak değil, hangi
kanalın gerçekten kullanılabilir olduğunu kanıtla ayırmak ve eksik kanal için
resmî talep zemini hazırlamaktır.

Son güncelleme: **02.12.2026** — incelemeyi yapan: geliştirme ajanı.

## 1. Sorunun teknik özeti

| İstek kaynağı | Sonuç |
| --- | --- |
| Yerel makine (TR ISP, tarayıcı UA) | **HTTP 200**, sayfa tam geldi |
| Vercel üretim (`fra1`) | **HTTP 403** |
| GitHub Actions runner | **HTTP 403** |
| `api.allorigins.win` / `api.codetabs.com` vekilleri | zaman aşımı |

Aynı kod, aynı başlıklar, farklı ağ → farklı sonuç. Yani engel uygulamada
değil, kaynağın **IP/ASN veya coğrafya kuralında**. Kural gereği bu engel
aşılmaz (başlık taklidi, vekil sunucu, TLS gevşetme yok).

Sunucu yanıtı bunu doğruluyor: `Server: cloudflare`, `x-powered-by: PleskWin`,
`cf-cache-status: DYNAMIC` — istek uygulama katmanına ulaşmadan kenarda
reddediliyor.

## 2. İBB açık veri envanteri (02.12.2026)

`data.ibb.gov.tr` CKAN API'si (`/api/3/action/package_search`) ile tarandı.
Deniz ulaşımıyla ilgili tüm veri kümeleri:

| Veri kümesi | İçerik | İptal bilgisi taşır mı? |
| --- | --- | --- |
| `public-transport-gtfs-data` | GTFS **statik**: `agency`, `calendar`, `routes`, `trips`, `stop_times`, `stops`, `shapes`, `frequencies` (CSV) | **Hayır.** Planlı tarife; iptal/duyuru katmanı yok, GTFS-RT yayımlanmıyor. |
| `sehir-hatlari-sefer-sayilari` | 2020–2025 yıllık sefer **sayıları** (XLSX) | Hayır, istatistik. |
| `istanbul-sehir-hatlari-iskeleleri` | İskele konumları (KML) | Hayır. |
| `ulasim-yonetim-merkezi-trafik-duyurulari-verisi` | UYM duyuruları, aylık CSV anlık görüntüsü (son dosya 01.11.2026, veri 31.10.2026'ya kadar) | **Kısmen, ama güncel değil.** Bkz. §3. |
| `istanbul-deniz-iskeleleri-yolcu-sayilari`, `deniz-ulasim-hatlari-vektor-verisi` vb. | Yolcu sayısı / vektör / istatistik | Hayır. |

`realtime`, `iptal`, `alert` aramaları **0 sonuç** döndü: İBB'de GTFS-RT
(Service Alerts / Trip Updates) yayımlanmıyor.

## 3. UYM verisinde "Şehir Hatları Sefer Bildirisi" var — ama durmuş

`ulasim-yonetim-merkezi-trafik-duyurulari-verisi` içinde duyuru türü bazında
kayıt sayısı ve **son kayıt tarihi**:

| Duyuru türü | Kayıt | Son kayıt |
| --- | --- | --- |
| `İDO Sefer Bildirisi` | 136 | 03.08.2026 |
| `Şehir Hatları Sefer Bildirisi` | 91 | **21.02.2025** |

Yani Şehir Hatları bildirimleri bu kanaldan **21 Şubat 2025'ten sonra hiç
yayımlanmamış**; veri kümesi ayrıca aylık CSV anlık görüntüsüdür (canlı akış
değil). Bu nedenle iptal kaynağı olarak kullanılamaz — kullanılsaydı 1,5 yıl
önceki bildirimler "güncel" gibi görünürdü, ki bu veri uydurmakla eşdeğerdir.

## 4. UYM'nin canlı JSON servisi deniz verisi içermiyor

`https://uym.ibb.gov.tr/Json/DuyuruServis?top=0` resmî ve canlı bir JSON
servisi (18 kayıt). İçerik dağılımı yalnızca **karayolu** türleri:
`16, 17, 18, 24, 38, 40` (kaza, arıza, bakım, yoğunluk…). Deniz/vapur/iskele
eşleşmesi: **0**. Bu servis iptal ihtiyacını karşılamıyor.

## 5. Sonuç: kullanılabilir resmî makine-okunur kanal YOK

Bugün itibarıyla Şehir Hatları iptal duyurularına erişmenin tek resmî yolu
`sehirhatlari.istanbul` HTML sayfası; o da bulut IP'lerini reddediyor.
Uygulamanın yapabileceği doğru davranış budur ve uygulanmıştır:

- İptal listesi sessizce boş kalmaz; kaynak "Doğrulanamadı" bloğunda, kısa
  neden + son deneme saati + resmî site bağlantısıyla gösterilir.
- Kaynağa erişilemediği hâlde "iptal yok" denmez.
- Başarısız kaynak 5 dakika backoff'a alınır (resmî site gereksiz yorulmaz).
- Gecelik iş akışı firma bazlı tarama durumunu özetler ve uyarı üretir
  (`scripts/report-announcement-coverage.mjs`).

## 6. Resmî talepte istenmesi gerekenler (teknik şartname)

Aşağıdakilerden **biri** yeterlidir:

1. **GTFS-RT Service Alerts** (tercih edilen): `FeedMessage` (protobuf) veya
   JSON; `alert.informed_entity` içinde `agency_id` + `route_id` + `stop_id`;
   `alert.effect = NO_SERVICE` / `CANCELLED`; `active_period` alanı dolu.
   Yayın adresi herkese açık ve kimlik doğrulamasız olmalı.
2. **JSON iptal servisi**: günlük iptal listesi (hat, yön, kalkış saati, iptal
   nedeni, yayın zamanı) — UYM'nin `Json/DuyuruServis` biçimine benzer.
3. **IP izni**: `sehirhatlari.istanbul/tr/iptal-seferler` sayfasına Vercel
   (`fra1`) ve GitHub Actions çıkış adreslerinden erişim. Vercel çıkış IP'leri
   dinamik olduğu için bu seçenek kırılgandır; 1 veya 2 tercih edilmelidir.

Ek şartlar:

- Kaynak saat dilimi Europe/Istanbul, saat biçimi 24 saat (`HH:mm`).
- Duyuru yayın zamanı makine-okunur olmalı (tazelik kapısı buna dayanır).
- "İptal yok" bilgisi de açıkça dönmeli (boş liste ile "erişilemedi" ayırt
  edilebilsin).
- Servis kesintisinde HTTP 5xx/429 ile ayrıştırılabilir hata dönmeli.

## 7. Gönderilecek talep metni (kopyala-yapıştır)

> **Konu:** Şehir Hatları iptal sefer duyurularının makine-okunur yayımlanması
>
> Sayın İstanbul Büyükşehir Belediyesi / Şehir Hatları A.Ş.,
>
> İstanbul deniz ulaşımı için geliştirdiğimiz yolcu bilgilendirme
> uygulamasında, işletmelerin **resmî** iptal duyurularını göstermek
> istiyoruz. Kuralımız gereği doğrulanmamış hiçbir iptal bilgisini
> yayımlamıyoruz.
>
> `sehirhatlari.istanbul/tr/iptal-seferler` sayfasındaki duyuruları
> okuyabiliyoruz; ancak sayfa, barındırma sağlayıcımızın (Vercel, AB) ve CI
> sunucularımızın IP adreslerine **HTTP 403** döndürüyor. Aynı istek Türkiye'deki
> bir ağdan HTTP 200 dönmektedir. Bu nedenle engelin aşılması yerine resmî ve
> sürdürülebilir bir kanal talep ediyoruz.
>
> Talep ettiğimiz seçeneklerden biri yeterlidir:
> 1. İptal duyurularının **GTFS-Realtime Service Alerts** olarak yayımlanması
>    (protobuf veya JSON, kimlik doğrulamasız),
> 2. İptal listesinin **JSON servisi** olarak sunulması (hat, yön, kalkış
>    saati, neden, yayın zamanı),
> 3. Sayfaya adı geçen IP aralıkları için erişim izni verilmesi.
>
> Duyuruların yayın zamanı ve "iptal yok" durumu da makine-okunur olursa,
> yolcuya "doğrulanamadı" demek zorunda kalmadan güncel bilgi verebiliriz.
>
> Saygılarımızla.

## 8. Kanal açılınca yapılacaklar (hazır plan)

1. `ANNOUNCEMENT_SOURCES` içine yeni kaynak eklenir; `validate` fonksiyonu
   yanıtın gerçekten Şehir Hatları verisi olduğunu doğrular (yanlış sayfa/HTML
   hata sayfası kabul edilmez).
2. Parser, kaynağın **yayın zamanını** `publishedAt` + `publishedAtSource:
   "SOURCE"` olarak doldurur; tarih uydurulmaz.
3. `docs/DATA-SYNC.md` tablosuna kontrol sıklığı ve hata davranışı yazılır.
4. Fixture'lar gerçek yanıtla kaydedilir; parser testi takvimden bağımsız
   (`nowMs` enjeksiyonu) yazılır.
5. Erişim yine başarısız olursa davranış değişmez: "doğrulanamadı" bloğu.

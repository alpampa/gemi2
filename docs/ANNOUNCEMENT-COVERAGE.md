# İptal Duyurusu Kapsam Tablosu

Son doğrulama: **03.12.2026** (yerel ağ, HTTP durum kodları, gövde içeriği ve
browser ağ trafiği elle kontrol edildi).

Bu tablo "hangi firmanın iptal bilgisi gerçekten kontrol ediliyor?" sorusunun
tek doğru cevabıdır. Kapsam dışı firma için arayüz "iptal yok" demez; kaynağı
yoksa bunu söyler.

## Firmalar iptali NEREDE yayımlıyor?

Tek tip kaynak yok. Bu yüzden tarama **kanal** tabanlıdır: her firma birden çok
kanalla tanımlanır, kanallar paralel taranır, sonuçlar `id` ile birleştirilir.
Bir kanal boş/bozuk dönerse diğer kanaldaki iptal gizlenmez; hiçbir kanal
okunamazsa firma `FAILED` ("doğrulanamadı") raporlanır.

## Kapsanan kaynaklar (5)

| Firma | Kanal(lar) | Ne tür veri | 03.12.2026 sonucu |
| --- | --- | --- | --- |
| Şehir Hatları | `sehirhatlari.istanbul/tr/iptal-seferler` | Ayrı **iptal seferler** sayfası | SCANNED — bugün tarihli duyuru, 4 iptal kalemi |
| Dentur Avrasya | `denturavrasya.com/tr-TR/duyurular` | **Duyurular** listesi (ayrı iptal sayfası yok) | SCANNED — 20 duyuru, 8'i iptal başlıklı; en yenisi 02.12.2026 |
| Mavi Marmara | `durum.mavimarmara.net/feed.json` | Firmanın kendi canlı **durum akışı** | Akış `besiktas/kabatas/sirkeci = cancelled` diyor, ancak damgası **29.11.2026** → "doğrulanamadı" (aşağıya bakın) |
| Turyol | `turyol.com/Home/AktifPopupDuyurulari` | Ana sayfa **popup** duyurusu | SCANNED — aktif popup yok (boş `.container`) |
| İDO | `api.ido.com.tr/idows/v2/announcements?searchType=CANCEL_VOYAGE` + `…=ADDITIONAL_VOYAGE` | Sitenin kendi kullandığı resmî **JSON servisi** (POST) | SCANNED — 132 iptal kaydı; bugünün iptalleri (03.12.2026 Kadıköy-Yenikapı-Armutlu-Bursa 14:00 vb.) |

## Kapsanmayan firmalar (1)

| Firma | Durum | Kanıt (03.12.2026) | Sonuç |
| --- | --- | --- | --- |
| Prens Tur | **Kaynak yok** | `/duyurular`, `/duyuru.html`, `/haberler.html` → **404**. Firmanın kendi SSS metni iptallerin web sitesi, Facebook ve telefonla duyurulduğunu söylüyor; Facebook kimlik doğrulama istiyor | Arayüzde "doğrulanamadı" + resmî site bağlantısı |

## Değişiklik: İDO artık taranıyor (03.12.2026)

Daha önce "Angular SPA, içerik JavaScript ile üretiliyor, statik HTML'de kayıt
yok" denilerek kapsam dışı bırakılmıştı. Bu doğruydu ama eksikti: sitenin
**kendi kullandığı** duyuru servisi makine-okunur JSON döner.

- GET → `405 Method Not Allowed`
- **POST** → `200`, `{"count":132,"results":[…]}`

Kayıt şeması: `announcementTitle` (sefer günü + saat), `announcementContent`
(insan okur metin), `announcementDate` (**yayın anı**), `creationTypeEnum`
(`CANCEL_VOYAGE` / `ADDITIONAL_VOYAGE` / `CHANGE_VOYAGE_TIME`).

Kritik ayrım: iptal **seferin yapılacağı güne** aittir, duyurunun yayımlandığı
güne değil. Üç gün önce duyurulmuş yarınki iptal "dünün iptali" değildir. Bu
yüzden `publishedAt` = başlıktaki sefer günü (`GG.AA.YYYY`); yayın anı yalnız
kaynak doğrulamasıdır. Tarihi okunamayan kayıt yayımlanmaz.

## Değişiklik: Mavi Marmara bayat akış (03.12.2026)

Eski parser, akışın `updated_at` damgası **bugün değilse** boş liste
dönüyordu. Bu, resmî kaynağın "cancelled" dediği hatları tamamen gizliyor ve
arayüzde sessizce "iptal yok" gibi görünmesine yol açıyordu (03.12.2026'da
damga 29.11.2026 idi).

Yeni davranış, uydurmadan:

1. Kayıt, kaynağın **kendi damgasıyla** üretilir (`publishedAt` = 29.11.2026).
2. `isAnnouncementCurrent` bu kaydı **bugünün iptali saymaz** (bayat iptal
   gösterilmez).
3. Kanal "bugün için doğrulanmış bilgi yok" nedenini taşır; firma `FAILED`
   raporlanır ve arayüz "doğrulanamadı: akış şu hatları iptal gösteriyor ama
   damgası 29.11.2026" der.

Böylece ne resmî "iptal" bilgisi gizlenir ne de bayat bilgi bugünün iptali
diye sunulur.

## Bilinen sınırlar (dürüstçe)

1. **Turyol yalnız popup kanalını okuyor.** Sayfada `#kayan-duyuru` (kayan
   yazı) yalnız CSS'te tanımlı; DOM'da içerik ve onu dolduran bir AJAX çağrısı
   yok (03.12.2026 ağ trafiği kontrolü). `/Home/Duyurular` ve
   `/Home/IptalSeferler` **404**. Bu yüzden ikinci bir makine-okunur kanal
   kanıtlanamadı; popup boşsa "0 duyuru" denir.
2. **Dentur'da ayrı iptal sayfası yok.** Duyuru akışı taranıyor. Ana sayfa
   kartlarında geçen iptal metinleri duyuru akışıyla aynı kaynaktan geliyor;
   ayrı ve daha güncel bir kanal kanıtlanmadı.
3. **Tarihsiz duyuru yayımlanmaz.** Kaynaktan yayın/geçerlilik tarihi
   çıkarılamayan iptal duyurusu gösterilmez; tarih uydurulmaz.
4. **Prens Tur için "iptal yok" denmez.** Sitede makine-okunur kanal yok;
   Facebook/telefon resmî kanaldır ama otomatik taranamaz.

## Değişiklik: Turyol doğrulaması

`isTuryolPage` eskiden koşulsuz `true` dönüyordu. Bu, bozuk/boş/yönlendirme
yanıtını "geçerli" sayıp **"SCANNED, 0 duyuru"** — yani "iptal yok" —
üretiyordu. Artık gerçek sayfa imzası (`AktifDuyurular` /
`AktifPopupDuyurulari`) aranır; imza yoksa kaynak `FAILED` raporlanır.
Boş popup sayfası bu imzayı taşıdığı için hâlâ geçerli "0 duyuru"dur.

## Soru: "Tüm firmaların iptalleri kontrol edildi mi?"

**Kısmen.** 6 firmadan 5'i makine-okunur kaynakla taranıyor. Prens Tur'un
sitede taranabilir kanalı yok; arayüz bu firma için "iptal yok" demez,
"doğrulanamadı" der. Mavi Marmara'nın akışı bayatsa sonuç yine
"doğrulanamadı"dır; bayat iptal bugünün iptali diye gösterilmez.

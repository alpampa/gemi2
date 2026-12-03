# İptal Duyurusu Kapsam Tablosu

Son doğrulama: **03.12.2026** (yerel ağ, HTTP durum kodları ve gövde içeriği
elle kontrol edildi).

Bu tablo "hangi firmanın iptal bilgisi gerçekten kontrol ediliyor?" sorusunun
tek doğru cevabıdır. Kapsam dışı firma için arayüz "iptal yok" demez; kaynağı
yoksa bunu söyler.

## Kapsanan kaynaklar (4)

| Firma | Taranan adres | Ne tür veri | 03.12.2026 sonucu |
| --- | --- | --- | --- |
| Şehir Hatları | `sehirhatlari.istanbul/tr/iptal-seferler` | Resmî **iptal seferler** sayfası | SCANNED — bugün (03.12.2026) tarihli duyuru, 4 iptal kalemi |
| Dentur Avrasya | `denturavrasya.com/tr-TR/duyurular` | **Duyurular** (iptal sayfası yok; `…/iptal-seferler` 404) | SCANNED — 20 duyuru, 8'i iptal başlıklı; en yenisi 02.12.2026, **bugün iptal yok** |
| Mavi Marmara | `durum.mavimarmara.net/feed.json` | Firmanın kendi durum feed'i | SCANNED — 0 duyuru |
| Turyol | `turyol.com/Home/AktifPopupDuyurulari` | **Popup duyuruları** | SCANNED — aktif popup yok (boş `.container`) |

## Kapsanmayan firmalar (2)

| Firma | Durum | Kanıt (03.12.2026) | Sonuç |
| --- | --- | --- | --- |
| İDO | **Kaynak alınamıyor** | `/tr/iptal-seferler` HTTP **200** ama gövde yalnız `<title>…Online Bilet Al…</title>`; içerik JavaScript ile üretiliyor, statik HTML'de iptal kaydı **yok** | Arayüzde "doğrulanamadı" + resmî site bağlantısı |
| Prens Tur | **Kaynak yok** | `/duyurular` HTTP **404** (1.022 bayt hata sayfası) | Arayüzde "doğrulanamadı" + resmî site bağlantısı |

## Bilinen sınırlar (dürüstçe)

1. **İDO iptalleri hiç kontrol edilmiyor.** Sayfa var ama sunucu tarafında
   ayrıştırılamıyor. JavaScript çalıştıran bir tarayıcı otomasyonu (headless)
   eklenmedikçe bu boşluk kapanmaz. Bu, bilinçli bir kapsam kararıdır; sahte
   "iptal yok" üretilmez.
2. **Turyol yalnız popup kanalını okuyor.** Firmanın iptal duyurusunu başka bir
   sayfada yayımlayıp yayımlamadığı doğrulanmadı. Popup boşsa "0 duyuru"
   denir; bu "Turyol'da hiçbir yerde iptal yok" anlamına gelmez.
3. **Dentur'da ayrı iptal sayfası yok.** Duyuru akışı taranıyor. Bugün tarihli
   iptal duyurusu yoksa "bugün iptal yok" denir.
4. **Tarihsiz duyuru yayımlanmaz.** Kaynaktan yayın tarihi çıkarılamayan iptal
   duyurusu (ör. Şehir Hatları'ndaki 3 tarihsiz "iptal" başlığı) gösterilmez;
   tarih uydurulmaz.

## Değişiklik: Turyol doğrulaması

`isTuryolPage` eskiden koşulsuz `true` dönüyordu. Bu, bozuk/boş/yönlendirme
yanıtını "geçerli" sayıp **"SCANNED, 0 duyuru"** — yani "iptal yok" —
üretiyordu. Artık gerçek sayfa imzası (`AktifDuyurular` /
`AktifPopupDuyurulari`) aranır; imza yoksa kaynak `FAILED` raporlanır.
Boş popup sayfası bu imzayı taşıdığı için hâlâ geçerli "0 duyuru"dur.

## Soru: "Tüm firmaların iptalleri kontrol edildi mi?"

**Hayır.** 6 firmadan 4'ü makine-okunur kaynakla taranıyor; İDO ve Prens Tur
kapsam dışı. Arayüz bu iki firma için "iptal yok" demez, "doğrulanamadı" der.

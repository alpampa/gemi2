# Merkezî iptal ve kaynak izleme · 11 Aralık 2026

Önceki ürün önerisiyle birleştirilen uygulama, resmî kanıtı yolcu kararından ayırır. Seçili yolculuk önceliklidir. Ana çalışma ağacına ve çalışan yerel toplayıcıya dokunulmadı.

## A. Mevcut sistem

Firma adaptörleri, paralel çok kanallı tarama, firma başına tek satır, uygulama içi detay ve diğer duyurularla iptal bandının ayrımı korundu. Önceki açıklar arşivin canlı doğrulama yerine geçmesi, saatlerin eşleştirmeyi gerçekten daraltmaması, geniş iskele kesişimleri, işletmeciye sabit kategori atanması, eski/yeni metnin saklanmaması ve BUDO’nun kapsam dışında kalmasıydı.

## B. Resmî kaynak envanteri

Kaynakların kontrol zamanları, sonuçları ve keşfedilen bağlantılar [ham kanıt raporunda](evidence/announcement-sources-2026-12-11.json) bulunur. Rapordaki saatler UTC, arayüz Europe/Istanbul kullanır.

- **Şehir Hatları** — https://sehirhatlari.istanbul/tr/iptal-seferler. İptal özeti ve duyuru detayları korunur. Ana sayfadaki diğer kanallar ayrıca keşfedilir. Karantinadaki tarife iptal eşleştirmesinde kullanılmaz.
- **İDO** — https://www.ido.com.tr/tr/iptal-seferler. Resmî API’nin CANCEL_VOYAGE ve ADDITIONAL_VOYAGE POST servisleri korunur. Ana sayfanın temiz tarayıcı kontrolünde zaman aşımı oldu; JSON servisinin durumu ayrıdır.
- **BUDO** — https://budo.burulas.com.tr/tr/Budo/CancelledVoyages ve https://budo.burulas.com.tr/tr/Budo/AllAnnouncements eklendi. Görülen headerTitle / specialOffer / lostItem biçimi ayrıştırılır. Açık “İptal Sefer Bulunamadı” metni ile okunamayan görsel ayrılır. Güncel tarife aktarılmadığı için BUDO adına saat, ücret veya gemi üretilmez. Logo kaynağı https://budo.burulas.com.tr/img/budo/budologo.png.
- **Mavi Marmara** — https://durum.mavimarmara.net/feed.json. Kaynağın durum değişikliği tarihiyle gerçek kontrol zamanı ayrıdır. Ana sayfa da keşif kapsamındadır.
- **Dentur Avrasya** — https://www.denturavrasya.com/tr-TR/duyurular. Liste/detay adaptörü korunur. Adalar, şehir içi ve Yalova bağlantılı metinler kendi güzergâh kapsamıyla değerlendirilir.
- **Prens Tur / Prenstur** — https://www.prenstur.net. Sosyal bağlantı aday olarak kaydedilir. Otomatik duyuru kanalı doğrulanamadı; “iptal yok” denmez. Mevsimsel tarife afişi iptal kaynağı yerine geçmez.
- **Turyol** — https://turyol.com/Home/AktifPopupDuyurulari. Aktif popup adaptörü korunur. Adalar, Boğaz ve Dış Hatlar olayları işletmeci adına sabitlenmez.

Yönetici görünümünde mevcut tarife araştırma adresleri de yer alır. Bunlar bütün aktif güzergâhların yeniden doğrulandığı iddiası değildir. Kaynak veya tazelik kapısını geçemeyen güzergâh sefer eşleştirmesine alınmaz. Yeni işletmeci/güzergâh tahminle eklenmez.

## C. Yayın ve eşleştirme

Resmî HTTPS alan adı, SOURCE yayın tarihi ve son 15 dakikadaki gerçek kontrol damgası zorunludur. Benzer alan adı, URL’de kullanıcı bilgisi ve özel port reddedilir. Canlı erişim hatasında eski arşiv yolcuya yeniden yayımlanmaz. Bir kanal başarısızken başka kanalda doğrulanan iptal korunur; eksik kapsam ayrıca gösterilir. Boş kısmi tarama “iptal yok” sayılmaz.

Tam sefer, saat aralığı, uğrak atlama, güzergâh değişikliği, geçici durdurma, yeniden başlama, ek sefer, bilgi ve belirsizlik ayrılır. Uğrak iptali veya kontrollü devam metni bütün seferi iptal etmez. Tek saat yalnız o kalkışı etkiler. Saat aralığı dışındaki kalkış etkilenmez. Yön kaynak gövdesinden okunur; ters yön için karşılıklı ifade gerekir. İptal listesi sıralı güzergâhla eşleşir. “Bazı seferler” ve ayrıştırılamayan çok güzergâhlı saatler kesin iptal olmaz.

Tekil olay kimliği, ilk görülme, son gerçek doğrulama, yayın tarihi, çoklu kanıt URL’leri, saat/iskele ipuçları ve içerik sürümleri tutulur. Aynı işletmeci/tarih/tam içerik farklı kanallarda tek olay olur. Güncellenen kaynak kimliği korunur. Yaklaşık metin benzerliğiyle farklı olaylar birleştirilmez. Aynı açık kapsamda iptal ve yeniden başlama çelişirse yolcuya kesin karar verilmez. Kaynaktan kaldırılma yeniden başlama kanıtı değildir.

Durumlar ACTIVE_VERIFIED, PENDING_VERIFICATION, SOURCE_UNAVAILABLE, STALE_DATA, CONFLICTING_EVIDENCE, EXPIRED ve RESUMED olarak ayrılır. KV’de isteğe bağlı alanlar kullanılır; göç gerekmez. En fazla 200 olay, olay başına 20 kanıt ve 10 sürüm saklanır. Uzun vadeli değişmez arşiv için ayrı kalıcı arşiv sonraki adımdır.

## D. Yolcu görünümü ve işletim

Seçili hat / Tüm hatlar / Favori hatlarım seçimi cihazda saklanır ve sıfırlanabilir. Favori kategoriler yalnız yayımlanabilir tarifede karşılığı olan açık favorilerden türetilir. Geçerli arama favori görünümünün önüne geçer. Yeni konum, arama geçmişi veya gizli davranış takibi eklenmez. Son kontrol zamanı satır ve detayda gösterilir. API hatasında önceki iptaller temizlenir. İstemci 30 saniyede bir tazelik denetler; sekmeye dönüşte yeniden sorgular.

Yönetici panelindeki “Kaynak ve iptal izleme” mevcut yönetici anahtarıyla korunur. Kaynak sağlığı, kanallar, aday bağlantılar, inceleme gerekçeleri, kanıtlar ve eski/yeni sürümler gösterilir. Manuel yeniden kontrol dağıtık kilidi kullanır. Serbest URL kabul eden veya kanıtsız onayla yolcu verisi yayımlayan CRUD eklenmedi. Düzeltme adaptörde yapılır ve resmî kaynak yeniden kontrol edilir.

Kritik kaynak hedefi 5 dakika, ana sayfa keşfi 30 dakikadır. Monitor hatasında üstel bekleme en fazla 15 dakikadır. API aynı süreçteki eşzamanlı taramaları birleştirir; bu çok sunucu örneği için ortak kota garantisi değildir. CAPTCHA/engel aşılmaz. Son arka plan turu 15 dakikayı aşarsa veya hiç çalışmadıysa yönetici uyarılır. Dışarı e-posta/push gönderilmez.

**Beş dakikalık sürekli görev kendiliğinden kurulmuş değildir.** Mevcut Vercel yapılandırması günlük taramadır. Hazır haricî tetikleyici şu komutla çalışır.

    npm run monitor:announcements -w apps/web

CRON_SECRET gerekir. GEMI2_MONITOR_URL isteğe bağlıdır; varsayılan uç https://gemi2-one.vercel.app/api/cron/monitor adresidir. --once tek tur çalıştırır. Sürekli kullanımda süreç yöneticisi/işletim sistemi servisi ve kalıcı KV gerekir. KV_REST_API_* veya UPSTASH_REDIS_REST_* mevcut sözleşmesi korunur. Mevcut 15 dakikalık yerel toplayıcı değiştirilmedi.

Salt okunur kaynak araştırması komutları şunlardır.

    npm run inspect:sources -w apps/web
    npm run inspect:sources -w apps/web -- --render

İkinci komut temiz tarayıcı bağlamında JS sonrası DOM’u inceler; yerel Playwright Chromium gerekir. Önceki cookie/localStorage ilk ziyaret popup’ını gizlemez. Araç üretim tarifesine veya duyuru snapshot’ına yazmaz. Yönlendirmeler yalnız onaylı işletmeci alan adında kabul edilir.

**PDF metin çıkarımı, OCR ve sosyal medya içerik API’si kurulmuş değildir.** PDF/görsel/popup/JS/sosyal bağlantı keşfi yapılır, okunamayan içerik inceleme adayı kalır. Bu nedenle bütün yayın biçimlerinin eksiksiz yakalandığı iddia edilmez. Tarayıcı DOM kanıtı otomatik yolcu yayınına dönüşmez. Belirsiz tarih aralıkları ve çok güzergâhlı kısmi değişiklikler adaptör ve insan incelemesi gerektirir.

## E. Doğrulama

- Canlı resmî kaynak kontrolünde 6 işletmeci denendi, 6 kontrol başarılı, 0 tamamen başarısız; 1 işletmecide otomatik kanal yok. Bu sayılar olay yakalama doğruluğu değildir.
- 7 ana sayfa HTTP ile okunabildi, 63 aday kanal bulundu. Temiz tarayıcı 6 işletmeci için kanıt topladı; İDO ana sayfasında zaman aşımı kaydedildi. İDO’nun JSON servisi ayrı olarak okunabildi.
- Yeni merkezî güvenilirlik dosyasında 35 test, tam web birim testlerinde 505 test geçti. Tarihî resmî duyuru fixture’ları gerçek dünya doğrulaması yerine geçmez. Eşleştirme testlerinin sentetik tarife kanıtı üretime yazılmaz.
- Standart Turbopack üretim derlemesi ve derleme içindeki TypeScript kontrolü temiz bağımlılıklı çalışma alanında geçti. ESLint 0 hata ve mevcut 148 uyarıyla tamamlandı. Gizli anahtar taraması temiz.
- Yerel üretim API kontrolünde 17 duyuru ve 2 sefer eşleştirmesi döndü. Dönen duyurularda eksik resmî kaynak veya kontrol zamanı yoktu. Bu, 11 Aralık 2026 11:18 İstanbul saatiyle yapılan noktasal kontroldür.
- Masaüstü Chromium, Pixel 7 ve iPhone 13 üzerinde toplam 115 tarayıcı kabul kontrolü doğrulandı. Desteklenmeyen WebKit servis çalışanı davranışına ait 5 test atlandı. İlk toplu koşuda 102 test geçti; sabit test portu ve WebKit kaynak sorunları nedeniyle kalan 10 kontrol port düzeltmesi ve tek worker ile tekrar edilerek geçti. Yönetici kanıt/sürüm görünümünün 3 ek kontrolü de geçti. Yönetici görünümü sentetik test verisiyle test edilir; gerçek anahtarsız GET/POST erişimleri 401 döner.

Yeni yolcu saat/ücret/durak/gemi verisi eklenmedi. BUDO yalnız kaynak izleme kaydıdır. Bu çalışma alanının üretime dağıtıldığı veya 5 dakikalık görevin etkinleştirildiği iddia edilmez.

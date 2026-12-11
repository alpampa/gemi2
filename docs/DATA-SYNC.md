# Veri senkronizasyonu ve doğrulama tablosu

Bu belge, yolcu verisinin hangi kaynaktan, hangi sıklıkla kontrol edildiğini ve
hata durumunda ne yapılacağını belgeler (kök `AGENTS.md` veri doğruluğu kuralı).
Zamanlar TR = UTC+3 sabitidir.

## Zamanlama (tek tablo)

| Tetik | Kaynak | Zaman (UTC) | Zaman (TR) | Ne yapar |
| --- | --- | --- | --- | --- |
| Gecelik tarife + duyuru senkronu | `.github/workflows/nightly-tariff-sync.yml` | `0 20 * * *` | 23:00 | Dentur.tarife çekimi, duyuru snapshot üretimi (görüntüden) |
| Gecelik canlı tarama | `apps/web/vercel.json` → `/api/cron/scan-announcements` | `5 21 * * *` | 00:05 | Çok-firmalı canlı iptal taraması (`getLiveScan({ force: true })`) |
| İzleme turu (monitor) | `/api/cron/monitor` uç noktası | Otomatik zamanlama YOK | — | Çağrıldığında `runMonitorTick` çalıştırır |

Kod içi yorumlarda artık kullanılmayan `0 22 * * *` gibi zamanlar
kaldırıldı; tek kaynak bu tablodur.

## Kaynak başına izleme

| Operatör | Duyuru kaynağı | Kontrol yöntemi | Sıklık | Hata davranışı |
| --- | --- | --- | --- | --- |
| Şehir Hatları | sehirhatlari.istanbul/tr/iptal-seferler | HTTP tarama (canlı) + yerel toplayıcı + snapshot | 15 dk (yerel toplayıcı, TR ağı); 00:05 TR gecelik | Erişilemezse iptal listesinde "doğrulanamadı" bloğunda gösterilir; kaynak 5 dk backoff'a alınır |
| Dentur Avrasya | denturavrasya.com/tr-TR/duyurular | HTTP tarama | 00:05 TR gecelik | Snapshot'a düşer |
| Mavi Marmara | durum.mavimarmara.net/feed.json | HTTP tarama (durum akışı) | 00:05 TR gecelik | Akış `updated_at` bugün değilse kayıt kendi tarihiyle saklanır ama "bugünün iptali" sayılmaz; firma "doğrulanamadı" raporlanır |
| Turyol | turyol.com/Home/AktifPopupDuyurulari | HTTP tarama (popup) | 00:05 TR gecelik | Sayfa imzası yoksa `FAILED` (sessiz "0 iptal" yok) |
| İDO | api.ido.com.tr/idows/v2/announcements?searchType=CANCEL_VOYAGE + `ADDITIONAL_VOYAGE` | HTTP **POST** (resmî JSON servisi) | 00:05 TR gecelik + 15 dk yerel toplayıcı | Servis erişilemezse "doğrulanamadı"; tarihi okunamayan kayıt yayımlanmaz |
| Prens Tur | resmî site duyuru bölümü yok | Taranamaz (web sitesi + Facebook + telefon) | — | "doğrulanamadı" olarak işaretlenir; "iptal yok" denmez |

## Tazelik sınıfları (`apps/web/src/lib/utils/data-freshness.ts`)

| Veri | Taze | Eskimekte | Bayat (uyarı) | Yayından gizlenir |
| --- | --- | --- | --- | --- |
| Duyuru/iptal (dakika) | ≤ 90 dk (`ANNOUNCEMENT_FRESH_MAX_MIN`) | ≤ 360 dk (`ANNOUNCEMENT_STALE_MIN`) | > 360 dk → kırmızı bant | — |
| Tarife (saat) | ≤ 36 saat | — | — | > 36 saat |

Not: `ANNOUNCEMENT_*` eşikleri `data-freshness.ts` içinde tek kaynak
tanımlıdır (ayrıca `constants.ts`'e kopyalanmamıştır; çift kaynak istenmez).

### Tarife gizleme kapısı (sefer kayıtları)

`timetable-engine.getLiveOrOfficialSchedules`, her sefer kaydının `verifiedAt`
damgasını `resolveTripFreshness` ile değerlendirir:

- `verifiedAt` **varsa** ve yaş `SCHEDULE_EXPIRY_DAYS` (45 gün) sınırını aşıyorsa
  kayıt **yayımlanmaz**; sayı `dataQuality.expiredCount` olarak raporlanır.
- `verifiedAt` **yoksa** veya kaynak adresi eksikse kayıt yayımlanmaz; incelemeye alınır.
  işaretlenir ve arayüzde "doğrulama tarihi yok" denir. Tarih uydurulmaz.
- Yayımlanan kayıtların en eski damgası arayüzdeki güven panelinde gösterilir.

36 saatlik süre, günlük kontrolün bir sonraki turuna sınırlı çalışma payı bırakır. Hata ve çelişki durumunda yayım daha erken engellenir.

## Bilinen provens eksiği (05.11.2026)

Kayıt-seviyesi `verifiedAt` şu kaynaklarda **bilinçli olarak yoktur**, çünkü
yerel kayıtta son başarılı kontrol zamanı tutulmamış: Şehir Hatları
(`official-scraped-schedules.json`), Turyol (`turyol-scraped.json`), Prens Tur
(JPEG afiş). Bu kayıtlar karantinada tutulur ve yayımlanmaz.
Tarihli kaynaklar: Bostancı (05.11.2026), Mavi Marmara (04.10.2026 — kaynak
sayfaların erişim tarihi), Dentur (JSON `generatedAt`), Dış Hatlar
(`turyol-dis-hat-scraped.json`, 03.12.2026 — Turyol resmî tarife servisi).

## Dış Hatlar (İstanbul dışı seferler)

`category: "DIS_HATLAR"` altında yalnızca kaynağı doğrulanmış İstanbul dışı
seferler yayımlanır.

| Hat | Kaynak | Durum |
| --- | --- | --- |
| Turyol — Eminönü/Kadıköy ↔ Çınarcık, Kocadere, Esenköy (Yalova) | `turyol.com/Home/Tarifeler` (POST tarife formu + `/Tarife/GetVarislar2`) | Doğrulandı 03.12.2026; saat, gün ve ücret kaynakta yazdığı gibi |
| İDO — Bursa, Bandırma, Armutlu | `api.ido.com.tr/idows/v2/announcements` yalnızca iptal/ek sefer duyurusu veriyor; makine-okunur tarife yok | **Doğrulanamadı** — sefer yayımlanmaz, arayüzde nedeni yazılır |

Kurallar:

- Varış saati kaynakta yayımlanmıyorsa `arrivalTime` boş kalır; süre tahmini
  resmî varış yerine geçmez.
- Kaynakta yazılı hizmet kısıtı (`serviceNote`, örn. "hafta içi yalnızca Cuma")
  kartta aynen gösterilir; gün bayrakları bunu tek başına anlatamaz.
- Bu yüzden günler `runsOnWeekdays` listesiyle (1=Pazartesi … 7=Pazar) tutulur
  ve seçili tarihin gerçek gününe göre filtre uygulanır. "Hafta içi yalnızca
  Cuma" ifadesi Pazartesi–Perşembe günlerinde sefer göstermez; listede olmayan
  gün için uydurma sefer üretilmez, boş sonuç ve gün açıklaması gösterilir.
- **Zaman tutarlılığı** (`lib/utils/timetable-integrity.ts`): varış saati
  kalkıştan sonra ve makul sürede olmak zorundadır; duraklar kesin artan sırada
  ve varıştan önce gelmelidir. Kaynak tablosunda sütun kayması olabiliyor
  (örn. Karaköy→Üsküdar 07:15 → 07:00 veya Karaköy→Kadıköy 18:25 varış 18:55
  iken Bostancı durağı 19:25). Böyle bir alan **tahminle düzeltilmez**:
  varış yayımlanmaz, durak listesi `stopsUnverified` ile işaretlenip gizlenir
  ve arayüz "doğrulanamadı" der. `npm run validate:data` bu kuralı kapı olarak
  uygular; zaman mantığı bozuk kayıtla yayına çıkılamaz.
- Turyol hem İstanbul içi hem İstanbul dışı çalıştığı için `operator-registry`
  içinde `alsoCategories: ["DIS_HATLAR"]` taşır; firma iki bölümde de kendi
  tarifesiyle görünür. Aynı sefer iki kategoriye kopyalanmaz.

## Değişiklik tespiti

- Belirgin fark (aynı alan, nettesabık değişim): arşive `ChangeEvent` olarak yazılır.
- Belirsiz fark: insan incelemesi için `monitor.recentChanges` içinde
  önceki/yeni değer ile saklanır; otomatik yayını aşmaz.

## Yayın öncesi kontrol listesi

1. `npm run validate:data` (tarife + duyuru kaynak alanları) geçmeli.
2. Duyuru snapshot'ının `generatedAt` damgası güncel mi? Değilse duyuru
   arayüzde kırmızı bantla gösterilir; yayın durdurulur.
3. Cron/Actions zamanları bu belgeyle uyuşmalı.
4. Değişiklik kapsamındaki her tarife kaydının `verifiedAt` damgası bugünkü
   doğrulamayla güncellenmeli; 36 saati aşan kayıt varsa yayıma çıkarılmaz.

## Bilinen boşluklar

- Şehir Hatları/Mavi Marmara sayfaları Vercel'den 403 dönebilir: engel
  AŞILMAZ; resmî açık veri/İBB GTFS veya işletmeci izni yolu benimsenmelidir.
  **Kanıt (29.11.2026):** aynı istek/UA yerel makineden HTTP 200, Vercel
  (`fra1`) ve GitHub Actions runner'ından HTTP 403. Yani engel kod/başlık
  değil, kaynak tarafındaki IP/ASN kuralıdır; başlık veya bir vekil sunucu
  (proxy) eklemek çözüm değildir (ve kural gereği denenmez).
  **Davranış:** canlı tarama başarısız olduğunda iptal listesi sessizce boş
  kalmaz; `CancellationBoard` içinde firma adı, kısa neden ("Resmî site
  isteği reddetti (HTTP 403)"), son deneme saati ve resmî site bağlantısı ile
  "Doğrulanamadı" bloğu gösterilir. Başarısız kaynak 5 dakika boyunca
  yeniden denenmez (`live-scan-cache`), böylece her istemci yoklamasında
  10-16 sn'lik proxy beklemesi oluşmaz. Gecelik iş akışı firma bazlı durumu
  özetler (`npm run report:announcements`).
  Ayrıntılı kaynak incelemesi ve İBB'ye gönderilecek talep metni:
  `docs/OFFICIAL-DATA-REQUEST.md`.
- Kalıcı depo (KV) ve dakikalık izlemeye yönelik barındırma kararları kullanıcıda
  (bkz. DUZELTME_RAPORU.md, Faz 3.4).


## 11 Aralık 2026 yayın kapısı

Tarife yayın süresi son başarılı doğrulamadan itibaren 36 saattir. Kaynağı veya kontrol zamanı eksik, gelecekte tarihli ve aynı kimlikte çelişen kayıt yayımlanmaz. Eski Şehir Hatları ham kayıtları QUARANTINED ve gerekçesiyle korunur. Yeniden yayın için resmî belge eşlemesi ve güncel kontrol zamanı gerekir. Tarama zamanı toplama sırasında kaydedilir. Dentur kayıtları doğrudan hat sayfası URL’sini taşır. Hatalı kaynakta son kontrol ileri alınmaz. Günlük toplayıcı sonucu, yayın kapısı ve üretim sürümü ayrı izlenmelidir.

İstemci boş sunucu yanıtını cihaz tarifesiyle doldurmaz. Service worker, ağdan doğrulanamayan gezinmede geçmiş yolcu HTML’i yerine doğrulanamadı ekranı gösterir.

## Merkezî iptal izleme güncellemesi · 11 Aralık 2026

Duyuru API’si yalnız başarılı ve son 15 dakika içinde gerçekten kontrol edilmiş resmî kaynak kayıtlarını yayımlar. Erişim hatasında eski snapshot yolcuya yeniden yayımlanmaz. Kritik kaynakların sorgu aralığı 5 dakika, istemci yenilemesi 1 dakikadır. İstemci tazelik kontrolü 30 saniyede bir yapılır. Firma başına tek satır ve uygulama içi detay korunur.

Arka plan monitor ucu dağıtık kilidi, üstel hata beklemesi, tekil olayları ve önceki/yeni içerik geçmişini kullanır. Ana sayfa/popup/PDF/görsel/sosyal bağlantı keşfi 30 dakikada bir yapılabilir. Tarayıcı tabanlı keşif ayrı yerel araçtır. Keşfedilmiş bağlantı doğrulanmış iptal anlamına gelmez.

Vercel yapılandırması hâlâ günlük taramayı tanımlar. Beş dakikalık tetikleyici kurulmuş gibi raporlanmaz. `npm run monitor:announcements -w apps/web` haricî sürekli süreç olarak çalıştırılabilir; `CRON_SECRET`, erişilebilir yeni sürüm ve kalıcı KV gerekir. Ayrıntılar `docs/CENTRAL-CANCELLATION-MONITOR.md` dosyasındadır.

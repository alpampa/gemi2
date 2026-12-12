# Güvenilir firma, tarife ve iptal takibi

## Yayın ve kanıt sözleşmesi

Uygulama üretimde `codex/runtime-data` dalındaki `tariffs.json` ve
`monitor.json` dosyalarını okur. Dosya, resmî kaynak yerine geçmez: her satırda
asıl işletmeci URL'si, gerçek okuma zamanı, SHA-256 ve son başarılı güncelleme
tutulur. Tarife yalnız başarılı kaynak kontrolüyle eşleşiyorsa kabul edilir.
Şema/erişim/tazelik hatasında eski derlemedeki tarifeye geri dönülmez.

GitHub, mevcut açık deponun yetkili yazıcısı ve sürümlü geçmiş deposudur.
Üretimde KV/PostgreSQL kimlik bilgisi bulunmadığı için yeni ücretli hizmet
kurulmadı. Git kalıcı denetim geçmişini sağlar; süreç belleği kalıcı depo diye
raporlanmaz. PostgreSQL'e geçiş gerekirse JSON sözleşmesi korunabilir.

`SOURCE_PERIOD`: dönem günleri kaynakta açık. Şehir Hatları'nın resmî PDF'si
7 Eylül 2026–27 Haziran 2027 dönemini gösterir. PDF'nin onaylı SHA-256 değeri
değişirse yeni dönem otomatik tahmin edilmez; Şehir Hatları yayını inceleme
bekler. `SOURCE_DATE`: İDO/BUDO yanıtında doğrudan hizmet günü vardır.
`CHECKED_DAY`: dönem günleri açık olmayan güncel tarife sayfası yalnız tarama
gününün izinli gün sütunlarıyla yayımlanır; sonraki günlere taşınmaz.

Tarife tazelik üst sınırı 36 saattir. İptal kontrolü 15 dakika sonra güncel
kanıt olmaktan çıkar. Başarısız deneme başarılı kontrol zamanını yenilemez.

## Gerçek zamanlayıcı

`.github/workflows/reliable-source-monitor.yml` tek otomatik yayın hattıdır:

- `2-57/5 * * * *` UTC: beş dakika hedefli iptal turu ve tarihli İDO durumu.
- `10 0 * * *` UTC: 03:10 İstanbul günlük bütün tarife kaynakları.
- `0 1 * * 1` UTC: Pazartesi 04:00 İstanbul resmî işletmeci/hat/sezon keşfi.

GitHub planlayıcısı kesin zaman garantisi vermez. Gerçek kontrol damgası ve
10 dakikalık gecikme uyarısı yönetici panelinde gösterilir; 15 dakikadan eski
kontrol güncel iptal kanıtı sayılmaz. Tarayıcı 60 saniyede bir yeni yayını
alır; bu sorgu arka plan taraması olarak raporlanmaz. Veri dalının son commit
kimliği bir dakika önbelleğe alınır ve dosyalar o commit kimliğiyle okunur.
Dosya önbelleği örnek başına 30 saniyedir. Dal adresine geri dönüşte de
bütün kayıtlarda özgün kontrol zamanı ve yayın sınırları korunur.

Vercel'in eski günlük cron'u kaldırıldı. Eski gece üreticileri elle bakım
işi olarak korundu; üretim sefer listesi bu eski derleme dosyalarını okumaz.
Yerel mevcut 15 dakikalık duyuru toplayıcısı bu değişiklikte değiştirilmedi.

## Firma/hat onayı

`verified-source-catalog.json`, 11 Aralık araştırmasındaki sekiz ana marka,
117 hat/yön kaynak kaydı ve resmî oda kayıtlarını içerir. Bunlar benzersiz
fiziksel hat veya eksiksiz aktif ruhsat sayısı değildir. TUHİM'in tam güncel
işletmeci–izin–hat listesi hâlâ edinilmelidir. Oda üyeliği aktif sefer kanıtı
olarak kullanılamaz; şubeler bağımsız firma gibi sayılmaz.

Haftalık keşif yalnız resmî sayfalarda gerçekten görülen bağlantı ve oda
kayıtlarını aday yapar. Yeni aday `PENDING_ADMIN_APPROVAL` durumundadır.
Yönetici panelinden GitHub iş akışına geçilerek `review_candidate` kimliği ve
`approve`/`reject` kararı yetkili hesapla kaydedilir. Karar; kaynak URL'si,
aday kimliği, karar veren hesap ve zamanıyla `review-decisions.json` içinde
sürümlenir. Onay `APPROVED_FOR_VERIFICATION` anlamına gelir; adaptör, aktif
hat, takvim ve resmî tarife doğrulanmadan yolcu yayını otomatik açılmaz.

Kaynaklar sabit katalogdan gelir. Serbest URL çalıştırma, CAPTCHA aşma,
üçüncü taraf sefer saati veya kaynaksız OCR yayını yoktur.

## Kategori ve tarih

Tek sınıflandırıcı yolculuğun kalkış ve son varışına bakar. İstanbul bağlantılı
farklı il uçları Dış Hatlar; İstanbul içindeki ada uçları Adalar; onaylı Boğaz
uçları Boğaz; kalan bilinen İstanbul uçları İç Hatlar olur. Bilinmeyen veya
iki ucu İstanbul dışında olan kayıt kategori tahminiyle yayımlanmaz. Kaynak
etiketi ve ara durak kategori kuralını geçersiz kılamaz.

Ring tablosunda araç dönüş ucu ile yolcu bacağı ayrılır. Saatler yalnız kaynak
sütunlarından taşınır. Bilinmeyen biniş yasağı/özel koşul varsa satır incelemeye
bırakılır. Aynı saat farklı günlerde farklı tarihli kimlik taşır. Açık hizmet
günü dinamik saat çözümleyicisine de verilir; dünün 00:15 kalkışı yarına taşınmaz.

İptal eşleştirmesi işletmeci, yön, kaynak sefer kimliği (varsa), hizmet günü ve
saati kapsar. `CONFIRMED` ve `FRESH` olmayan eşleşme kesin iptal olamaz.
İDO'nun `status` alanındaki iptal, `statusForWeb=Normal` ile silinmez. Tarihli
sefer durumu ile duyuru çelişirse kayıt karantinaya alınır.

İptal kartı gün listesinde kalır. Sonraki kontrol başarısız/eksik olursa önceki
iptal normal sefer yapılmaz: “Son doğrulanmış durum: İptal; güncel durum
doğrulanamadı” olarak zamanı ve kaynağıyla gösterilir. Geçmiş günün iptali yeni
güne taşınmaz. Duyurunun kaybolması tek başına yeniden başlama kanıtı değildir.

## İşletmeciye özgü kapsam

- Şehir Hatları: resmî 31 hat detay URL'si günlük okunur. Açık gün başlığı ile
  dipnot ayrı ayrıştırılır. Desteklenmeyen biniş/iskelesel koşullar raporlanır.
- Turyol: araştırmada resmî seçicide ve POST yanıtında doğrulanmış 42 yön;
  hafta içi/Cumartesi/Pazar sütunları ayrı. Dört boş seçenek yayımlanmaz.
- Mavi Marmara: 21 resmî tarife URL'si; saatler ve yıldız gün kısıtları; tahmini
  ara durak veya varsayılan ücret üretilmez.
- Dentur: dört makine-okunur hat adaptörü. Yalova–Adalar ve desteklenmeyen
  yeni görsel biçimler ayrıca doğrulanmadan saat üretilmez.
- İDO: resmî sitenin tarihli `api.ido.com.tr/.../ido/voyages` yanıtı; ilk
  onaylı on yön dışındaki yeni yönler inceleme kuyruğuna gider.
- BUDO: resmî `GetTerminalList` ve `GetSeferSaatleri` istekleri 11 Aralık'ta
  görüldü. Kabataş–Mudanya iki yönünün tarihli yanıtı kullanılır. Yeni görülen
  İhlas/Armutlu yönleri yönetici onayı ve kaynak doğrulaması bekler.
- Beyden: Beykoz–Yeniköy'ün açık hafta içi/sonu sütunları. Beykoz–Sarıyer
  saatlerinin çalışma günleri kaynakta açık olmadığından bu satırlar incelemede.
  Ana sayfa/popup okunamaması veya eksik kapsam “iptal yok” yapılmaz.
- Prens Tur: ana sayfadaki güncel tarife yazısından resmî afiş bağı izlenir.
  Görsel SHA-256 eşleşmesi zorunlu; 19 gidiş ve 19 dönüş satırı birebir alınır.
  1., 3. ve 5. satırlar hafta sonu ve tatillerde yapılmaz. Değişen afiş insan
  incelemesi bekler; otomatik OCR çıktısı doğrudan yolcuya açılmaz.

Sosyal hesap bağlantısı, sosyal içerik API erişimi veya kesintisiz izleme
anlamına gelmez. Bu kapsam açıkça yönetici panelinde yazılır.

## Yerel doğrulama ve işletim

Normal birim testleri kaynakları taklit eder ve gerçek dünya doğrulaması değildir.
Canlı üretici yalnız açık `GEMI_COLLECT_RUNTIME=1`, `GEMI_COLLECT_MODE` ve
`GEMI_RUNTIME_DATA_DIR` ile çalışır. Üretici, resmî kaynağı gerçekten okuduğu
andan aldığı damgayı yazar; testin başarı damgasını tarife doğrulaması yapmaz.

Yerel Next sunucusu `GEMI_RUNTIME_DATA_DIR` ile aynı gerçek yayın dosyalarını
okuyabilir. Vercel'de bu yerel dosya yolu kullanılmaz. Yayın öncesinde gerçek
HTTP yanıtları, JSON şeması, tarihli iptal ve kart görünümü birlikte kontrol
edilmeli; test sayısı tek başına yayın kanıtı olarak sunulmamalıdır.

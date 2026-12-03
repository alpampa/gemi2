# Yerel duyuru toplayıcı (Şehir Hatları iptalleri)

## Neden var

`sehirhatlari.istanbul` **Cloudflare bot doğrulaması** uyguluyor. Ölçüm
(02.12.2026):

| İstek kaynağı | Sonuç |
| --- | --- |
| Ev/ofis ağı (tarayıcı) | HTTP 200, sayfa geldi |
| Vercel `fra1` | HTTP 403 |
| GitHub Actions runner | HTTP 403 |
| `r.jina.ai` (okuyucu servis) | "Just a moment…" doğrulama ekranı |
| `api.codetabs.com` | HTTP 522 |
| `api.allorigins.win` | bağlanamadı |
| `corsproxy.io`, `api.cors.lol` | bağlanamadı / 429 |
| `mobil.sehirhatlari.istanbul` | HTTP 530 (kaynak sunucu yok) |

Yani sunucudan "okuma motoru" ile çözülecek bir engel değil: veri merkezi
IP'lerine bot doğrulaması gösteriliyor. Bu doğrulamayı **aşmaya çalışmak
yasak** (kök `AGENTS.md`); ayrıca kırılgandır.

Çözüm: resmî duyurular **Türkiye'deki bir ağdan** toplanır. Parser, tarih
doğrulaması ve birleştirme kuralları üretimdekiyle **aynı koddur**; yalnız
"çeken" makine farklıdır.

## Kullanım

```powershell
cd apps/web
npm run collect:announcements           # çek + kapsam raporu
npm run collect:announcements -- --push # çek + commit + push (yayına gider)
```

Kurumsal proxy/TLS zinciri olan ağlarda Node `fetch failed` verirse betik
otomatik olarak `--use-system-ca` ile çalışır (TLS doğrulaması **gevşetilmez**,
yalnız işletim sisteminin güven deposu da kullanılır).

## Otomatikleştirme (Windows Görev Zamanlayıcısı)

Her 15 dakikada bir çalıştırın — böylece yeni bir iptal duyurusu en geç 15
dakikada yayına yansır.

**Commit/deploy seli koruması:** İçerik (duyurular + kaynak durumu) değişmediyse
toplayıcı yalnız zaman damgası için commit atmaz; en geç 45 dakikada bir
"canlıyım" damgası (heartbeat) commit eder. Böylece günde ~96 deploy yerine
en fazla ~32 deploy oluşur ve Vercel günlük dağıtım sınırına dayanmaz.

1. `taskschd.msc` → **Create Task** (Create Basic Task değil).
2. **General:** "Run whether user is logged on or not" işaretle.
3. **Triggers:** New → Daily, **Repeat every 15 minutes** for 1 day, süresiz.
4. **Actions:** New → Start a program
   - Program: `cmd.exe`
   - Arguments: `/c cd /d "D:\PROJE ÇALIŞMALARI\YAYILANAN PROJELERİM\Gemi2\apps\web" && npm run collect:announcements -- --push >> "%TEMP%\vapur-collect.log" 2>&1`
5. **Conditions:** "Start only if on AC power" işaretini kaldır.
6. **Settings:** "If the task is already running, do not start a new instance".

Elle doğrulama:

```powershell
schtasks /run /tn "VapurDuyuruToplayici"
Get-Content "$env:TEMP\vapur-collect.log" -Tail 20
```

### Tek komutla kurulum (yönetici PowerShell)

Görev yoksa aşağıdaki blok görevi oluşturur. Yol sizin klonunuza göre
değiştirilebilir; `-- --push` bilinçli olarak açıktır, aksi halde yayına
yansımaz.

```powershell
$repo = "D:\PROJE ÇALIŞMALARI\YAYILANAN PROJELERİM\Gemi2\apps\web"
$action = New-ScheduledTaskAction -Execute "cmd.exe" `
  -Argument "/c cd /d `"$repo`" && npm run collect:announcements -- --push >> `"%TEMP%\vapur-collect.log`" 2>&1"
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) `
  -RepetitionInterval (New-TimeSpan -Minutes 15)
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 30) `
  -StartWhenAvailable
Register-ScheduledTask -TaskName "VapurDuyuruToplayici" `
  -Action $action -Trigger $trigger -Settings $settings `
  -Description "Gemi2 resmi duyuru toplayici (15 dk)" -Force
```

Kurulumu doğrulama:

```powershell
Get-ScheduledTask -TaskName "VapurDuyuruToplayici" | Select-Object TaskName, State
Get-ScheduledTaskInfo -TaskName "VapurDuyuruToplayici" |
  Select-Object LastRunTime, LastTaskResult, NextRunTime
```

`LastTaskResult = 267011` "görev henüz çalışmadı" demektir; ilk turdan sonra
`0` beklenir. Görev **yoksa** toplayıcı hiç çalışmıyor demektir: snapshot
bayatlar ve arayüz 120 dakika sonra "doğrulanamadı" gösterir — bu doğru
davranıştır, sahte tazelik üretilmez.

### Linux/macOS (cron)

```cron
*/15 * * * * cd /yol/Gemi2/apps/web && /usr/bin/npm run collect:announcements -- --push >> /tmp/vapur-collect.log 2>&1
```

## Güvenlik ve doğruluk kuralları

- **Veri uydurulmaz.** Toplayıcı yalnız resmî sayfayı çeker ve üretim
  parser'ından geçirir. Kaynak erişilemezse dosya **değişmez**.
- **Birleştirme:** Bu turda alınamayan firmanın önceki doğrulanmış kaydı
  silinmez (kendi `fetchedAt` damgasıyla korunur). Eski kayıt "güncel"
  gösterilmez: yayın kapısı `publishedAt === bugün` ve tazelik kapısı (45 gün)
  ayrı ayrı uygulanır.
- **Tarih zorunlu:** Kaynaktan yayın tarihi gelmeyen duyuru yayımlanmaz.
- Yalnız `announcements.json` commit edilir; kod değişmez.

## Ne zaman çalışmaz

Makine kapalıysa/uykudaysa toplama olmaz. Bu durumda arayüz yalan söylemez:
canlı tarama da başarısız olduğu için iptal kartında **"Doğrulanamadı"** bloğu
görünür (firma adı, kısa neden, son deneme saati, resmî site bağlantısı).
Arşivde **bugün** tarihli doğrulanmış duyuru varsa o gösterilir ve "canlı
tarama yapılamadı, son doğrulama … itibarıyla" notu eklenir.

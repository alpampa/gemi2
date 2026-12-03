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

**03.12.2026:** Tablodaki proxy yolları koddan **tamamen kaldırıldı**
(`announcements-agent.ts`). Kaynak erişilemezse artık tek deneme yapılır ve
dürüst `FAILED` / "doğrulanamadı" durumu döner; proxy üzerinden "başarılı"
görünen kayıt üretilmez.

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

Bu blok **doğrulanmıştır** (03.12.2026, Windows 11 / PowerShell 5.1): görev
kaydedildi, ilk tur `exit=0` ile çalıştı, `announcements.json` commit + push
edildi.

Notlar:
- Depo yolu Türkçe karakter içerdiği için `cmd.exe` yerine **PowerShell
  sarmalayıcı** kullanılır; `cmd.exe` kod sayfası yolu bozabilir.
- `-RepetitionDuration ([TimeSpan]::MaxValue)` **geçersizdir** (görev XML'i
  reddeder: `Duration:P99999999DT23H59M59S`). Bu yüzden günlük tetikleyici +
  1 günlük tekrar deseni kullanılır; süre sınırı oluşmaz.
- Tekrar deseni `StartBoundary`den (00:01) itibaren hesaplanır: görev
  kaydedildiği gün bir sonraki 15'in katında hemen çalışabilir.

```powershell
$repo   = "D:\PROJE ÇALIŞMALARI\YAYILANAN PROJELERİM\Gemi2\apps\web"
$script = "C:\ProgramData\Gemi2\vapur-collect.ps1"

# 1) Sarmalayıcı (ASCII yol, Unicode repo yolu parametre olarak geçer)
New-Item -ItemType Directory -Force -Path (Split-Path $script) | Out-Null
@'
param([Parameter(Mandatory = $true)][string]$RepoPath)
$ErrorActionPreference = "Continue"
$log = Join-Path $env:TEMP "vapur-collect.log"
$stamp = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
Add-Content -LiteralPath $log -Value "===== $stamp :: start =====" -Encoding UTF8
Set-Location -LiteralPath $RepoPath
& npm run collect:announcements -- --push *>&1 | Add-Content -LiteralPath $log -Encoding UTF8
$code = $LASTEXITCODE
Add-Content -LiteralPath $log -Value "===== $stamp :: exit=$code =====" -Encoding UTF8
if ($null -eq $code) { $code = 0 }
exit $code
'@ | Set-Content -LiteralPath $script -Encoding UTF8

# 2) Görev: günlük tetikleyici + 1 gün boyunca 15 dk tekrar
$action = New-ScheduledTaskAction -Execute "powershell.exe" `
  -Argument ('-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $script + '" -RepoPath "' + $repo + '"')
$trigger = New-ScheduledTaskTrigger -Daily -At "00:01"
$trigger.Repetition = (New-ScheduledTaskTrigger -Once -At "00:01" `
  -RepetitionInterval (New-TimeSpan -Minutes 15) `
  -RepetitionDuration (New-TimeSpan -Days 1)).Repetition
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 30) -StartWhenAvailable `
  -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName "VapurDuyuruToplayici" -Action $action `
  -Trigger $trigger -Settings $settings `
  -Description "Gemi2 resmi duyuru toplayici (15 dk)" -Force
```

Kurulumu doğrulama:

```powershell
Get-ScheduledTask -TaskName "VapurDuyuruToplayici" | Select-Object TaskName, State
(Get-ScheduledTask -TaskName "VapurDuyuruToplayici").Triggers[0].Repetition |
  Format-List Interval, Duration          # beklenen: PT15M / P1D
Get-ScheduledTaskInfo -TaskName "VapurDuyuruToplayici" |
  Select-Object LastRunTime, LastTaskResult, NextRunTime
```

`LastTaskResult = 267011` "görev henüz çalışmadı" demektir; ilk turdan sonra
`0` beklenir. Görev **yoksa** toplayıcı hiç çalışmıyor demektir: snapshot
bayatlar ve arayüz 120 dakika sonra "doğrulanamadı" gösterir — bu doğru
davranıştır, sahte tazelik üretilmez.

**Eşzamanlılık uyarısı:** `MultipleInstances IgnoreNew` yalnız görevin kendi
örneklerini sınırlar. Görev çalışırken elle `npm run collect:announcements`
başlatmak aynı dosyaya iki yazıcı demektir; elle test öncesi görevin bekleme
durumunda olduğundan emin olun.

**Oturum bağımlılığı (bilinçli):** Görev `LogonType = Interactive`,
`RunLevel = Limited` ile kayıtlıdır — yani **kullanıcı oturum açmışken** çalışır
ve yükseltilmiş yetki istemez. Bu tercih zorunludur: `git push`, kullanıcının
kimlik bilgisi yöneticisine (Git Credential Manager) bağlıdır. `SYSTEM` olarak
çalıştırmak push'u kimlik doğrulama hatasına düşürür. Bilgisayar kapalı veya
oturum kapalıyken toplama olmaz; `StartWhenAvailable` uyanma/kilit açılışında
kaçan turu telafi eder. Bu süre 120 dakikayı aşarsa arayüz doğru biçimde
"doğrulanamadı" gösterir.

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

## Doğrulanan davranış (03.12.2026)

İlk otomatik tur `09:16`'da çalıştı (`LastTaskResult = 0`):

| Kaynak | Durum | Adet | Yol |
| --- | --- | --- | --- |
| Şehir Hatları | SCANNED | 11 | direct (yerel ağ) |
| Dentur Avrasya | SCANNED | 20 | direct |
| Mavi Marmara | SCANNED | 0 | direct |
| Turyol | SCANNED | 0 | direct |

- Proxy yolu **kullanılmadı**; tüm kayıtlar `via: "direct"`.
- Snapshot commit + push edildi (`chore(duyuru): ...`), Vercel deploy tetiklendi.
- Üretim `/api/announcements`: `storedSnapshotAgeMinutes: 3`,
  `storedSnapshotStale: false`.

### Bilinçli davranış: `disruptions` boş olabilir

Aynı gün için `announcements` 1 kayıt (4 kalem iptal) dönerken `disruptions`
0 dönebilir. Bu bir hata değil, iki katmanlı tasarımın sonucudur:

- Yolcuya gösterilen iptal metni (`/iptaller/[slug]`, bülten) duyurunun
  **resmî metninden** üretilir; 03.12.2026 için 4 kalem doğru çıkarıldı
  ("Çengelköy-Kabataş … Kuzguncuk uğraması" vb.).
- Sefer kartına "iptal" rozeti (`disruptions`) yalnız hat eşleşmesi **kesin**
  olduğunda verilir. 03.12.2026 duyurusu hat listesi değil "uğrama" bazlı
  olduğundan eşleştirici 507 seferi `UNCERTAIN` ile işaretledi; bunların
  tamamını rozetlemek ağın büyük bölümünü yanlışlıkla "iptal" gösterirdi.
  Bu yüzden yayın katmanı `UNCERTAIN` satırları karta taşımaz.

Açık iş: "uğrama" bazlı iptalleri (yalnız o durak için) sefer bazında
kesinleştirmek. Bu, eşleştiriciye uğrak seviyesi modeli eklemeyi gerektirir;
uydurma yapılmadan çözülmesi ayrı bir iştir.

# Aşama 2 & 4 — İskele envanteri ve gemi kaydı kaynak kapısı

Son güncelleme: 2026-12-02

Bu belge, platform dönüşümünün ilk iki veri aşamasının **ne yaptığını ve neyi
yapmadığını** kaydeder. Kural: kanıt olmadan hiçbir bilgi kesin sayılmaz.

---

## Aşama 2 — İskele envanteri

### Kaynak

Tek yetkili kaynak: Şehir Hatları A.Ş. resmî iskele dizini
`https://sehirhatlari.istanbul/tr/iskeleler` (kontrol: 2026-12-02, HTTP 200,
yerel TR bağlantısı).

Dizin **46 iskele** yayımlıyor. Liste `src/lib/data/pier-registry.ts` içinde
`OFFICIAL_PIERS` olarak, her kayıt kendi `sourceUrl` + `verifiedAt` damgasıyla
tutuluyor.

### Ne yapıldı

1. `src/lib/data/pier-registry.ts` eklendi.
   - `PIER_CATALOG` — 46 resmî + 4 listede olmayan kayıtlı iskele.
   - `classifyEndpoint()` — bir `origin`/`destination` değerini
     `PIER` / `ROUTE` / `UNKNOWN` olarak sınıflandırır.
   - `ROUTE_ENTITIES` — tarife verisinde iskele gibi yazılmış ring/tur adları,
     her biri kanıt satırıyla.
2. `src/lib/data/piers.ts` alias tablosu genişletildi: resmî dizindeki 16 yeni
   ad tanınır hâle geldi (Aşiyan, Anadolu Kavağı, Ayvansaray, Balat, Barbaros
   Hayrettin Paşa, Beylerbeyi, Eyüpsultan/Eyüp, Fener, Hasköy, Kasımpaşa,
   Küçüksu, Pendik/Pendik İDO, Poyraz, Rumeli Kavağı, Sütlüce, Tuzla/Tuzla İDO,
   Arabalı iskeleler).
3. `normalizePierName` davranışı **değişmedi**: bilinmeyen ad aynen döner,
   tahmin yapılmaz. `boarding-deadline.ts` etkilenmedi.

### Kritik ayrım: iskele ≠ hat

Önceki analizde 17 ad "tanınmıyor" görünüyordu. Bunların 3'ü iskele değil,
**hat/ring adıydı**:

| Ad | Kayıt | Karar |
|---|---|---|
| `Adalar Ring (Bostancı)` | 9 | ROUTE |
| `Küçüksu - Anadolu Hisarı Ring` | 35 | ROUTE |
| `Gece Ring (Karaköy - Beşiktaş - Kadıköy)` | 4 | ROUTE |

Bu adlar artık iskele olarak eşleşmiyor ve koordinat/rota hesabına girmiyor.
Regresyon testi: `"Küçüksu - Anadolu Hisarı Ring"` iki iskele adı içermesine
rağmen `ROUTE` döner.

### Koordinat politikası

**Koordinat uydurulmadı.** 16 yeni iskele ad olarak kayıtlı, ancak
`ISTANBUL_PIERS` içinde koordinatları yok; `coordinates: "PENDING"` olarak
işaretliler. `pendingCoordinatePiers()` bu listeyi verir.

Neden: OSM Nominatim yalnız 6 iskele için sonuç verdi, Overpass uçları kapalı,
Wikidata boş döndü. Kısmi ve doğrulanmamış koordinat yazmak AGENTS.md ihlali
olurdu.

### Listede olmayan kayıtlı iskeleler

`Yenikapı`, `Bakırköy`, `Kartal`, `Arnavutköy` koordinat kayıtlı ama 2026-12-02
resmî dizininde yok. **Silinmedi**; `isOfficialPier: false` + `note` ile
işaretlendi. Bu "iskele kapatıldı" demek değil, "bu dönemin ŞH listesinde yok"
demektir.

### Arabalı iskeleler

`Çubuklu (Arabalı)` ve `İstinye (Arabalı)` ayrı tesis olarak tutuldu,
`Çubuklu`/`İstinye` ile **birleştirilmedi**. Test bunu kilitliyor.

---

## Aşama 4 — Gemi kaydı kaynak kapısı

### Durum tespiti

14 gemi kaydı vardı; hiçbirinde kaynak adresi yoktu. Vikipedi taraması:

| Gemi | Kaynak | Durum |
|---|---|---|
| Paşabahçe | Vikipedi | Doğrulandı |
| Barış Manço | Vikipedi | Doğrulandı |
| Fenerbahçe | Vikipedi | **Çelişkili** |
| Diğer 11 | — | Doğrulanamadı |

### Kaynaklı düzeltmeler

| Alan | Eski | Yeni | Kaynak |
|---|---|---|---|
| Paşabahçe kapasite | 2100 | **2120** | Vikipedi |
| Barış Manço kapasite | 1450 | **2100** (yaz) | Vikipedi |

Barış Manço'nun kış kapasitesi 1684; yaz değeri yazıldı ve `note` alanında
belirtildi.

### Çelişki: Fenerbahçe

Vikipedi'deki "Fenerbahçe (vapur)" 1953 yapımıdır ve 23.12.2008'de hizmetten
alınıp Rahmi M. Koç Müzesi'ne taşınmıştır. Kayıttaki değerler 1987 yapımı ve
farklı bir MMSI gösteriyor. Aynı adlı iki farklı gemi olabilir.

**Karar:** kayıt `verification: "UNVERIFIED"`, `status: "UNKNOWN"`,
`note: "ÇELİŞKİ…"` olarak işaretlendi. Hiçbir alan silinmedi; çelişki
çözülene kadar "doğrulanmadı" sayılır.

### Tip değişiklikleri (geriye uyumlu)

`RegisteredVessel`'a **opsiyonel** alanlar eklendi:
`status?`, `verification?`, `sources?`, `note?`. Mevcut kullanımlar
(`system-audit-agent`, `passenger-telemetry-agent`, `VesselHeritageModal`)
değişmedi.

Yeni yardımcılar:

- `activeFleet()` — `RETIRED` gemileri hariç tutar.
- `verifiedFleet()` — yalnız kaynaklı gemiler.
- `isVesselVerified()` — `verification` yoksa **false** (güvenli taraf).

### Arayüz

`MarineAisRadarModal` artık `activeFleet()` kullanıyor; hizmetten alınmış gemi
canlı radar listesinde görünmüyor. Doğrulanmamış her gemi için "doğrulanmadı"
rozeti eklendi.

---

## Test kanıtı

| Kapı | Sonuç |
|---|---|
| `npm run test` | **396/396** (44 dosya) |
| `npm run typecheck` | 0 hata |
| `npm run lint` | 0 error, 151 warning |
| `npm run build` | başarılı |
| `npm run validate:data` | geçti |
| Playwright axe | **18/18** (chromium + pixel-7 + iphone-13) |

Yeni test dosyaları:

- `src/lib/data/__tests__/pier-registry.test.ts` (17 test)
- `src/lib/agents/__tests__/fleet-registry-provenance.test.ts` (8 test)

---

## Bilinçli olarak YAPILMAYANLAR

1. **Koordinat üretilmedi.** 16 iskele `PENDING`.
2. **Ring adları iskeleye çevrilmedi.**
3. **Doğrulanmamış gemi alanları silinmedi** — mevcut özellik korundu, rozetle
   işaretlendi.
4. **Fenerbahçe çelişkisi çözülmedi** — yetkili kaynak (ŞH filo listesi veya
   TCG/Denizcilik Bakanlığı sicili) gerekiyor.
5. **Fotoğraf/lisans işi başlamadı** (Aşama 5).

## Sıradaki adım

- 16 iskele için **kaynaklı** koordinat: Şehir Hatları iskele detay sayfaları
  gömülü harita içeriyor mu doğrulanacak, yoksa OSM `ref`/`wikidata` etiketiyle
  eşleme yapılacak.
- Gemi kayıtları için ikinci doğrulama kaynağı (Equasis veya operatör filo
  sayfası) araştırılacak.

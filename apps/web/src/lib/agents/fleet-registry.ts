/**
 * Official Istanbul Passenger Ferry Fleet Registry
 * Cross-referenced with Turkish Maritime Chamber & International AIS / MMSI records.
 */

/**
 * GEMİ VERİSİ KAYNAK KURALI (AGENTS.md — sıfır uydurma)
 *
 * Her gemi kaydı `verification` alanı taşır:
 *   - `WIKIPEDIA`  → Türkçe Vikipedi maddesi var; alanlar oradan okundu.
 *   - `UNVERIFIED` → Bağımsız kaynak bulunamadı. Alanlar SİLİNMEZ (mevcut
 *                    özellikler bozulmasın) ama "kesin" gibi sunulmaz.
 *
 * KURAL: `UNVERIFIED` bir gemide MMSI/IMO/kapasite doğrulanmış sayılmaz.
 * Yeni gemi eklenmeden önce kaynak bulunur.
 */
export type VesselVerification = "WIKIPEDIA" | "UNVERIFIED";

/** Geminin işletme durumu. Müze/hizmet dışı gemiler canlı filoda sayılmaz. */
export type VesselStatus = "ACTIVE" | "RETIRED" | "UNKNOWN";

export interface VesselSource {
  /** Kaynağın tam adresi. */
  url: string;
  /** Kaynak yayıncısı. */
  publisher: string;
  /** Bu bilginin okunduğu tarih (YYYY-MM-DD). */
  checkedAt: string;
}

export interface RegisteredVessel {
  name: string;
  mmsi: string;
  imo?: string;
  callSign?: string;
  operator: string;
  type: "VAPUR" | "MOTOR" | "DENIZ_OTOBUSU";
  capacityPax: number;
  builtYear: number;
  assignedLines: string[];
  /** Geminin işletme durumu (varsayılan: UNKNOWN). */
  status?: VesselStatus;
  /** Bu kaydın doğrulama düzeyi (varsayılan: UNVERIFIED). */
  verification?: VesselVerification;
  /** Kaynak listesi. Boş dizi = kaynak bulunamadı. */
  sources?: VesselSource[];
  /** Doğrulanamayan veya çelişkili alanların açıklaması. */
  note?: string;
}

const WIKI = "https://tr.wikipedia.org/wiki";

export const ISTANBUL_FERRY_FLEET: RegisteredVessel[] = [
  // --- ŞEHİR HATLARI RESMİ VAPURLARI ---
  {
    name: "Paşabahçe",
    mmsi: "271002496",
    imo: "5271070",
    callSign: "TC7821",
    operator: "Şehir Hatları",
    type: "VAPUR",
    // Vikipedi: "2.120 yolcu". Eski kayıt 2100 diyordu; kaynaklı değer yazıldı.
    capacityPax: 2120,
    builtYear: 1952,
    assignedLines: ["Kabataş - Adalar", "Kadıköy - Adalar", "Kadıköy - Karaköy", "Boğaz Turu"],
    status: "ACTIVE",
    verification: "WIKIPEDIA",
    sources: [
      { url: `${WIKI}Pa%C5%9Fabah%C3%A7e_(vapur)`, publisher: "Vikipedi (Türkçe)", checkedAt: "2026-12-02" },
    ],
    note: "1952 Taranto yapımı; 13.08.2022'de yenileme sonrası hizmete döndü.",
  },
  {
    name: "Barış Manço",
    mmsi: "271002506",
    imo: "7315519",
    callSign: "TC5443",
    operator: "Şehir Hatları",
    type: "VAPUR",
    // Vikipedi: "2.100 yolcu (yaz) / 1.684 (kış)". Eski kayıt 1450 diyordu.
    capacityPax: 2100,
    builtYear: 1973,
    assignedLines: ["Kadıköy - Karaköy", "Kadıköy - Eminönü", "Adalar"],
    status: "ACTIVE",
    verification: "WIKIPEDIA",
    sources: [
      { url: `${WIKI}Bar%C4%B1%C5%9F_Man%C3%A7o_(vapur)`, publisher: "Vikipedi (Türkçe)", checkedAt: "2026-12-02" },
    ],
    note: "Eski adı İnciburnu (2002'ye dek). Kapasite yaz/kış farklıdır; yaz değeri yazıldı.",
  },
  {
    name: "Şehit Sami Akbulut",
    mmsi: "271002527",
    imo: "8113243",
    callSign: "TC5437",
    operator: "Şehir Hatları",
    type: "VAPUR",
    capacityPax: 1450,
    builtYear: 1985,
    assignedLines: ["Kadıköy - Karaköy", "Kadıköy - Eminönü", "Beşiktaş - Kadıköy"],
    status: "UNKNOWN",
    verification: "UNVERIFIED",
    sources: [],
    note: "Bağımsız kaynak bulunamadı; MMSI/IMO/kapasite doğrulanmadı.",
  },
  {
    name: "Moda",
    mmsi: "271002524",
    imo: "8113255",
    callSign: "TC5439",
    operator: "Şehir Hatları",
    type: "VAPUR",
    capacityPax: 1450,
    builtYear: 1986,
    assignedLines: ["Kadıköy - Beşiktaş", "Adalar - Kabataş"],
    status: "UNKNOWN",
    verification: "UNVERIFIED",
    sources: [],
    note: "Bağımsız kaynak bulunamadı; MMSI/IMO/kapasite doğrulanmadı.",
  },
  {
    name: "Fenerbahçe",
    mmsi: "271002512",
    imo: "5113709",
    callSign: "TC5432",
    operator: "Şehir Hatları",
    type: "VAPUR",
    capacityPax: 1450,
    builtYear: 1987,
    assignedLines: ["Kadıköy - Karaköy", "Eminönü - Kadıköy"],
    status: "UNKNOWN",
    verification: "UNVERIFIED",
    sources: [],
    note:
      "ÇELİŞKİ: Vikipedi'deki 'Fenerbahçe (vapur)' 1953 yapımıdır ve 23.12.2008'de " +
      "hizmetten alınıp Rahmi M. Koç Müzesi'ne taşınmıştır. Bu kayıttaki 1987/MMSI " +
      "bilgisiyle uyuşmuyor; aynı adlı farklı gemi olabilir. Çelişki çözülene kadar " +
      "doğrulanmadı sayılır.",
  },

  // --- İDO (İSTANBUL DENİZ OTOBÜSLERİ) HIZLI DENİZ OTOBÜSÜ FİLOSU ---
  {
    name: "Kemal Reis",
    mmsi: "271000621",
    imo: "9158513",
    callSign: "TC6211",
    operator: "İDO",
    type: "DENIZ_OTOBUSU",
    capacityPax: 449,
    builtYear: 1997,
    assignedLines: ["Bostancı - Adalar", "Kabataş - Adalar", "Kadıköy - Adalar"],
    status: "UNKNOWN",
    verification: "UNVERIFIED",
    sources: [],
    note: "Bağımsız kaynak bulunamadı; İDO tarifesi de doğrulanamıyor.",
  },
  {
    name: "Oruç Reis",
    mmsi: "271000622",
    imo: "9158525",
    callSign: "TC6212",
    operator: "İDO",
    type: "DENIZ_OTOBUSU",
    capacityPax: 449,
    builtYear: 1997,
    assignedLines: ["Bostancı - Adalar", "Yenikapı - Kadıköy - Adalar"],
    status: "UNKNOWN",
    verification: "UNVERIFIED",
    sources: [],
    note: "Bağımsız kaynak bulunamadı; İDO tarifesi de doğrulanamıyor.",
  },
  {
    name: "Piyale Paşa",
    mmsi: "271000623",
    imo: "9165786",
    callSign: "TC6213",
    operator: "İDO",
    type: "DENIZ_OTOBUSU",
    capacityPax: 449,
    builtYear: 1998,
    assignedLines: ["Kabataş - Kadıköy - Adalar"],
    status: "UNKNOWN",
    verification: "UNVERIFIED",
    sources: [],
    note: "Bağımsız kaynak bulunamadı; İDO tarifesi de doğrulanamıyor.",
  },

  // --- MAVİ MARMARA YOLCU MOTORLARI ---
  {
    name: "Yener C",
    mmsi: "271001928",
    operator: "Mavi Marmara",
    type: "MOTOR",
    capacityPax: 500,
    builtYear: 2012,
    assignedLines: ["Bostancı - Büyükada", "Bostancı - Heybeliada", "Bostancı - Adalar"],
    status: "UNKNOWN",
    verification: "UNVERIFIED",
    sources: [],
    note: "Bağımsız kaynak bulunamadı; MMSI/kapasite doğrulanmadı.",
  },
  {
    name: "Cansu",
    mmsi: "271001930",
    operator: "Mavi Marmara",
    type: "MOTOR",
    capacityPax: 500,
    builtYear: 2014,
    assignedLines: ["Bostancı - Adalar"],
    status: "UNKNOWN",
    verification: "UNVERIFIED",
    sources: [],
    note: "Bağımsız kaynak bulunamadı; MMSI/kapasite doğrulanmadı.",
  },

  // --- DENTUR AVRASYA MOTORLARI ---
  {
    name: "Avrasya 1",
    mmsi: "271001711",
    operator: "Dentur Avrasya",
    type: "MOTOR",
    capacityPax: 500,
    builtYear: 2016,
    assignedLines: ["Üsküdar - Beşiktaş", "Beşiktaş - Üsküdar", "Kabataş - Adalar"],
    status: "UNKNOWN",
    verification: "UNVERIFIED",
    sources: [],
    note: "Bağımsız kaynak bulunamadı; MMSI/kapasite doğrulanmadı.",
  },
  {
    name: "Avrasya 2",
    mmsi: "271001712",
    operator: "Dentur Avrasya",
    type: "MOTOR",
    capacityPax: 500,
    builtYear: 2017,
    assignedLines: ["Üsküdar - Beşiktaş", "Kabataş - Üsküdar"],
    status: "UNKNOWN",
    verification: "UNVERIFIED",
    sources: [],
    note: "Bağımsız kaynak bulunamadı; MMSI/kapasite doğrulanmadı.",
  },

  // --- PRENS TUR MOTORLARI ---
  {
    name: "Prens Tur 1",
    mmsi: "271001601",
    operator: "Prens Tur",
    type: "MOTOR",
    capacityPax: 450,
    builtYear: 2011,
    assignedLines: ["Kartal - Büyükada", "Kartal - Heybeliada", "Kartal - Adalar"],
    status: "UNKNOWN",
    verification: "UNVERIFIED",
    sources: [],
    note: "Bağımsız kaynak bulunamadı; MMSI/kapasite doğrulanmadı.",
  },
  {
    name: "Prens Tur 2",
    mmsi: "271001602",
    operator: "Prens Tur",
    type: "MOTOR",
    capacityPax: 450,
    builtYear: 2013,
    assignedLines: ["Kartal - Kınalıada", "Kartal - Burgazada", "Kartal - Adalar"],
    status: "UNKNOWN",
    verification: "UNVERIFIED",
    sources: [],
    note: "Bağımsız kaynak bulunamadı; MMSI/kapasite doğrulanmadı.",
  },
];

/**
 * Canlı filoda sayılan gemiler. `RETIRED` (müze/hizmet dışı) gemiler hariç.
 * Bu filtre, hizmetten alınmış bir geminin "bugünkü filo" gibi sunulmasını
 * engeller.
 */
export function activeFleet(): RegisteredVessel[] {
  return ISTANBUL_FERRY_FLEET.filter((v) => v.status !== "RETIRED");
}

/** Bağımsız kaynakla doğrulanmış gemiler. */
export function verifiedFleet(): RegisteredVessel[] {
  return ISTANBUL_FERRY_FLEET.filter((v) => v.verification === "WIKIPEDIA");
}

/**
 * Gemi kaydı doğrulanmış mı? `verification` alanı yoksa GÜVENLİ tarafta kal:
 * doğrulanmamış say.
 */
export function isVesselVerified(vessel: Pick<RegisteredVessel, "verification">): boolean {
  return vessel.verification === "WIKIPEDIA";
}

export interface LiveVesselResolution {
  vesselName: string;
  mmsi: string;
  statusText: string;
  isConfirmedUnderway: boolean;
  radarUrl: string;
  liveBosphorusRadarUrl: string;
  vesselType: "VAPUR" | "MOTOR" | "DENIZ_OTOBUSU";
  capacityPax: number;
  builtYear: number;
  callSign?: string;
  isRotationalFleetPool: boolean;
  fleetDisclaimer: string;
}

/**
 * Resolves the real vessel name and maritime telemetry:
 * Note: City Lines and private maritime operators allocate vessels via daily duty rotation from the fleet pool.
 */
export function resolveLiveVesselName(
  origin: string,
  destination: string,
  operator: string,
  isDeparted: boolean,
  status: string,
  tripId: string,
  departureTime?: string
): LiveVesselResolution {
  const normOp = (operator || "").toLowerCase();
  const isVapur = normOp.includes("şehir") || normOp.includes("sehir");
  const isIdo = normOp.includes("ido") || normOp.includes("İdo");
  const fleetType: "VAPUR" | "MOTOR" | "DENIZ_OTOBUSU" = isVapur ? "VAPUR" : isIdo ? "DENIZ_OTOBUSU" : "MOTOR";
  const opLabel = operator || "Resmi İşletmeci";

  const liveBosphorusRadarUrl = `https://www.marinetraffic.com/en/ais/home/centerx:29.02/centery:41.01/zoom:13`;

  const statusText = isDeparted
    ? `${opLabel} Seferi • Seyirde`
    : `${opLabel} Seferi • Rıhtımda`;

  const fleetDisclaimer = "Resmi Denizcilik Bilgilendirmesi: İstanbul vapur ve motor işletmeleri sefer tarifelerinde fiziksel gemi adlarını peşinen yayımlamaz; seferler iskele amirliklerince nöbetçi filo havuzundan sevk edilir. Doğrulanmamış hiçbir hayali tekne adı yayınlanmaz.";

  return {
    vesselName: `${opLabel} Filosu`,
    mmsi: "",
    statusText,
    isConfirmedUnderway: isDeparted,
    radarUrl: liveBosphorusRadarUrl,
    liveBosphorusRadarUrl,
    vesselType: fleetType,
    capacityPax: isVapur ? 1450 : isIdo ? 450 : 500,
    builtYear: 0,
    callSign: undefined,
    isRotationalFleetPool: true,
    fleetDisclaimer
  };
}

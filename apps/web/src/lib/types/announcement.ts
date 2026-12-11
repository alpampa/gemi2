/**
 * TRAFFIC RESTRICTION: "İSTANBUL DENİZ ULAŞIMI FIRMA AJANI" TİPLERİ
 */

/** Duyuru tipi */
export type AnnouncementType = "CANCELLATION" | "CANCELLED_TRIPS" | "SCHEDULE_CHANGE" | "INFO" | "EXTRA_SERVICE" | "WEATHER" | "RESUMED_SERVICE";

export interface OperatorAnnouncement {
  id: string;
  operator: string;
  title: string;
  /** Duyuru özeti / gövdeden çıkarılan ilk paragraf */
  body?: string;
  type: AnnouncementType;
  /** Etkilenen hat adları (bilinen isimlerle eşleşirse) */
  affectedLines?: string[];
  /** Metinde geçen sefer saatleri (ör. iptal duyurusundaki saatler) */
  mentionedTimes?: string[];
  /** Metinde geçen iskele / güzergâh adları */
  mentionedPiers?: string[];
  publishedAt?: string;
  /**
   * `publishedAt` kaynağı:
   *  - SOURCE: tarih resmî sayfadan okundu (güvenilir).
   *  - SCAN_DAY: kaynak tarih vermediği için tarama günü damgalandı. Damga
   *    DEĞİŞTİRİLMEZ; ertesi gün kayıt otomatik olarak "geçmiş" sayılır ve
   *    gösterilmez (bayat iptal 00:00'dan sonra kalmaz).
   */
  publishedAtSource?: "SOURCE" | "SCAN_DAY";
  /**
   * SÜREGELEN DURUM BİLDİRİMİ (olay değil, durum).
   *
   * Bazı kaynaklar tek seferlik duyuru değil, hat bazında CANLI DURUM yayımlar
   * (ör. Mavi Marmara `durum.mavimarmara.net/feed.json`: `status: cancelled`).
   * Bu kaynaklarda `publishedAt` "son DEĞİŞİKLİK" anıdır, iptalin olay tarihi
   * değil. Kaynak hâlâ "iptal" diyorsa bilgi geçerlidir; "bugün damgası yok"
   * diye gizlemek, firmanın açıkça yazdığı iptali yok saymak olur.
   *
   * GÜVENLİK SINIRI: bu muafiyet sonsuz değildir; `ONGOING_STATUS_MAX_AGE_DAYS`
   * aşılırsa kayıt yine yayımlanmaz.
   */
  ongoing?: boolean;
  sourceUrl: string;
  /** Canlı çekimde görülen flag (uydurma değil, kaynaktan geliyor) */
  sourceVerified: boolean;
  /** Gerçek okuma anı. Yayın tarihi yerine kullanılamaz. */
  checkedAt?: string;
  /** Tek olay altında birleştirilen resmî kanıt bağlantıları. */
  evidenceUrls?: string[];
  /** Resmî rezervasyon kaynağındaki tekil, tarihli sefer kimliği. */
  sourceVoyageId?: string;
  /** Doğrulanmış güzergâh eşleştirmesinin kategorileri. Boşsa inceleme gerekir. */
  categories?: ("IC_HATLAR" | "ADALAR" | "BOGAZ" | "DIS_HATLAR")[];
}

/** Duyuru → sefer eşleştirme sonucu (uygulamaya işlenir) */
export type DisruptionKind = "CANCELLED" | "DELAYED" | "EXTRA" | "SCHEDULE_CHANGE";

/**
 * Eşleştirme güven düzeyi.
 *  - CONFIRMED: duyuru resmî "İptal Seferler:" hat listesiyle birebir eşleşti.
 *  - UNCERTAIN: yalnızca iskele/saat sezgisiyle bağlandı (belirsiz — yolcuya
 *    "kesin iptal" gibi gösterilmez, "olası" olarak işaretlenir).
 * YANLIŞ İPTAL ÖNLEME: belirsiz eşleşmeler kullanıcıya iptal diye sunulmaz.
 */
export type DisruptionConfidence = "CONFIRMED" | "UNCERTAIN";

/**
 * Bozulmanın kaynak tazeliği.
 *  - FRESH: canlı taramadan bu turda doğrulandı.
 *  - STALE: kaynak bu turda erişilemedi; son doğrulanmış snapshot gösteriliyor.
 *  - UNKNOWN: tazelik bilinmiyor.
 */
export type DisruptionFreshness = "FRESH" | "STALE" | "UNKNOWN";

export interface TripDisruption {
  sourceUrl?: string;
  operator: string;
  /** Eşleşen RawOfficialTrip.id */
  tripId: string;
  kind: DisruptionKind;
  /** Duyuru başlığı/özeti */
  announcementTitle: string;
  announcementId: string;
  /** Ek açıklama (örn. neden) */
  reason?: string;
  /** Duyurunun geçerlilik tarihi/tarihi aralığı (YYYY-MM-DD) */
  validDate?: string;
  /** Eşleştirme güveni (yoksa CONFIRMED kabul edilir) */
  confidence?: DisruptionConfidence;
  /** Kaynak tazeliği (yoksa UNKNOWN) */
  freshness?: DisruptionFreshness;
  checkedAt?: string;
}

export interface AnnouncementsSnapshot {
  operator: string;
  fetchedAt: string;
  sourceUrl: string;
  announcements: OperatorAnnouncement[];
}

export interface DisruptionsStore {
  updatedAt: string;
  disruptions: TripDisruption[];
}

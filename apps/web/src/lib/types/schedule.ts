/**
 * Sefer veri modeli — tek kaynak (single source of truth).
 *
 * Bu tipler daha önce `app/page.tsx` ve `ScheduleCard.tsx` içinde tanımlıydı;
 * lib servislerinin sayfa/bileşen import etmesi dairesel bağımlılık riski
 * taşıdığı için merkezi tip modülüne taşındı.
 */

export type TripStatus =
  | "UNVERIFIED"
  | "ON_TIME"
  | "DEPARTING_SOON"
  | "BOARDING"
  | "DELAYED"
  | "CANCELLED"
  | "IN_TRANSIT"
  | "ARRIVING"
  | "COMPLETED";

export interface ScheduleCardDto {
  id: string;
  origin: string;
  destination: string;
  operator: string;
  routeTitle: string;
  departureTime: string;
  departureTime12: string;
  status: TripStatus;
  targetTimeIso?: string;
  serviceDate?: string;
  validityKind?: "SOURCE_DATE" | "SOURCE_PERIOD" | "CHECKED_DAY";
  effectiveFrom?: string;
  effectiveUntil?: string;
  operationalCheckedAt?: string;
  operationalStatus?: "CANCELLED" | "NORMAL" | "UNKNOWN";
  previousCancellationAt?: string;
  previousCancellationSource?: string;
  delayText?: string;
  vessel?: string;
  /** Kaynakta doğrulanmış platform; bilinmiyorsa boş string. */
  platform: string;
  platformSource?: "official" | "unknown";
  price: string;
  priceSource?: "official-operator" | "official-fare-table" | "unknown";
  progress: number;
  category?: 'IC_HATLAR' | 'ADALAR' | 'BOGAZ' | 'DIS_HATLAR';
  stops?: { name: string; time: string }[];
  /** Durak listesi kaynakta vardı ama kronolojik olarak tutarsızdı → yayımlanmadı. */
  stopsUnverified?: boolean;
  /** Yalnızca resmî tarifede yazan varış saati. */
  arrivalTime?: string;
  /** Seyir süresi tahmininden üretilen varış; arayüzde "~" ve "tahmini" ile gösterilir. */
  derivedArrivalTime?: string;
  arrivalSource?: "official" | "derived" | "unknown";

  /** Sürekli sefer penceresi ise start saati (HH:mm) */
  isContinuous?: boolean;
  /** Sürekli sefer pencere bitişi (HH:mm) */
  continuousUntil?: string;
  /**
   * Resmî kaynakta yazılı sıklık metni (örn. "10 dakikada bir").
   * Saat listesi değildir; olduğu gibi gösterilir.
   */
  serviceFrequencyLabel?: string;
  /**
   * Resmî tarifede yazılı hizmet notu (örn. "bu sefer hafta içi yalnızca Cuma
   * günleri yapılır"). Gün bayraklarının anlatamadığı kısıtı aynen gösterir.
   */
  serviceNote?: string;
  /**
   * Resmî kaynakta yazılı özel servis pencereleri (yoğun saat ring, gece
   * sıklığı). Saat listesi değildir; olduğu gibi gösterilir.
   */
  serviceWindows?: {
    kind: "RUSH" | "NIGHT";
    label: string;
    startTime: string;
    endTime: string;
    note: string;
  }[];
  /** Hat adı */
  lineName?: string;

  /** Gün tipi uygunluk bayrakları (Hafta İçi / Cumartesi / Pazar-Tatil seçici için) */
  runsToday?: boolean;
  runsWeekday?: boolean;
  runsSaturday?: boolean;
  runsSunday?: boolean;
  /**
   * Resmî gün listesi (1=Pazartesi … 7=Pazar). Doluysa seçili TARİHİN gerçek
   * gününe göre filtre uygulanır; "hafta içi yalnızca Cuma" gibi kısıtlar
   * Pazartesi gününde yanlışlıkla gösterilmez.
   */
  runsOnWeekdays?: number[];

  /** Kaydın resmî kaynaktan son doğrulanma zamanı (ISO). Bilinmiyorsa yok. */
  verifiedAt?: string;
  sourceUrl?: string;
  /** Tazelik seviyesi; UNKNOWN = doğrulama tarihi yok (taze iddia edilmez). */
  freshnessLevel?: "FRESH" | "AGING" | "STALE" | "UNKNOWN";
}

/** Sefer listesinin veri kalitesi özeti (tazelik kapısı sonucu). */
export interface ScheduleDataQuality {
  /** Kapıya giren kayıt sayısı */
  totalCount: number;
  /** Yayımlanan kayıt sayısı */
  publishedCount: number;
  /** Doğrulama süresi dolduğu için gizlenen kayıt sayısı */
  expiredCount: number;
  /** Kaynağı doğrulanamadığı veya çelişkili olduğu için gizlenen kayıt sayısı */
  undatedCount: number;
  /** Yayımlanan kayıtlar arasındaki en eski/en yeni doğrulama damgası */
  oldestVerifiedAt: string | null;
  newestVerifiedAt: string | null;
}

export interface SchedulesResponse {
  serverTimeIso: string;
  serverDateFormatted?: string;
  schedules: ScheduleCardDto[];
  dataQuality?: ScheduleDataQuality;
}

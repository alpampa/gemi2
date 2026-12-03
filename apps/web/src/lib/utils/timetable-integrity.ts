/**
 * TARİFE ZAMAN TUTARLILIĞI (tek karar noktası).
 *
 * Neden var: bazı resmî tarife tabloları sütunları kaydırılmış hâlde
 * yayımlanıyor. Örnek gerçek kayıtlar (03.12.2026 taraması):
 *
 *   Karaköy→Üsküdar  kalkış 07:15  varış 07:00   (varış kalkıştan ÖNCE)
 *   Karaköy→Kadıköy  kalkış 18:25  varış 18:55
 *                    durak: Eminönü 18:35, Moda 18:55, Bostancı 19:25
 *                    (Bostancı, varış Kadıköy'den SONRA; rota başlığında yok)
 *
 * Bir vapur kalkışından önce varamaz; son durak varıştan sonra olamaz.
 * Böyle bir satır gerçek tarife değildir. Kural: tutarsız alan YAYIMLANMAZ,
 * yerine "doğrulanamadı" denir. Saat tahminle düzeltilmez.
 *
 * Bu dosya saf fonksiyonlardan oluşur; motor (timetable-engine) ve veri
 * doğrulama betiği aynı kararı buradan alır.
 */

/** İstanbul içi en uzun tarifeli deniz yolculuğunun güvenli üst sınırı. */
export const MAX_PLAUSIBLE_TRIP_MINUTES = 180;

/** Gece yarısını aşan seferde tek bacak için kabul edilen üst sınır. */
const MAX_WRAPPED_LEG_MINUTES = 360;

export type TimingIssueCode =
  | "ARRIVAL_NOT_VALID_TIME"
  | "ARRIVAL_IMPLAUSIBLE"
  | "STOPS_INVALID_TIME"
  | "STOPS_BEFORE_DEPARTURE"
  | "STOPS_OUT_OF_ORDER"
  | "STOPS_AFTER_ARRIVAL"
  | "STOPS_DUPLICATE_TIME";

export interface TimingIssue {
  code: TimingIssueCode;
  message: string;
}

export interface TimingStop {
  name: string;
  time: string;
}

export interface TripTimingInput {
  departureTime: string;
  arrivalTime?: string;
  stops?: TimingStop[];
}

export interface TripTimingResult {
  /** Yalnızca mantıksal olarak doğrulanmış varış saati. */
  arrivalTime?: string;
  /**
   * Yalnızca kronolojik olarak tutarlı durak listesi. Tutarsızsa boş bırakılır
   * ki "doğrudan sefer" yanılgısına düşülmesin; `stopsUnverified` işaretlenir.
   */
  stops?: TimingStop[];
  /** Kaynakta durak listesi vardı ama tutarsız olduğu için yayımlanmadı. */
  stopsUnverified?: boolean;
  issues: TimingIssue[];
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export function hhmmToMinutes(value: string | undefined): number | null {
  if (!value || !HHMM.test(value)) return null;
  const [h, m] = value.split(":").map(Number);
  return h * 60 + m;
}

/**
 * `from` → `to` için geçen süre (dakika). Gece yarısını aşan seferde
 * (21:40 → 00:05) sarma uygulanır ve 145 dk döner.
 */
export function wrappedMinutesBetween(fromMinutes: number, toMinutes: number): number {
  return (toMinutes - fromMinutes + 1440) % 1440;
}

export function sanitizeTripTiming(input: TripTimingInput): TripTimingResult {
  const issues: TimingIssue[] = [];
  const depMinutes = hhmmToMinutes(input.departureTime);
  if (depMinutes === null) {
    return { stopsUnverified: !!input.stops?.length, issues };
  }

  // 1) Varış saati: yalnızca kalkıştan SONRA ve makul sürede ise yayımlanır.
  let arrivalTime: string | undefined;
  let arrivalElapsed: number | undefined;
  if (input.arrivalTime !== undefined) {
    const arrMinutes = hhmmToMinutes(input.arrivalTime);
    if (arrMinutes === null) {
      issues.push({
        code: "ARRIVAL_NOT_VALID_TIME",
        message: `varış saati "${input.arrivalTime}" geçerli HH:mm değil`,
      });
    } else {
      const elapsed = wrappedMinutesBetween(depMinutes, arrMinutes);
      if (elapsed === 0 || elapsed > MAX_PLAUSIBLE_TRIP_MINUTES) {
        issues.push({
          code: "ARRIVAL_IMPLAUSIBLE",
          message: `varış ${input.arrivalTime}, kalkış ${input.departureTime} ile mantıklı bir süre oluşturmuyor (${elapsed} dk)`,
        });
      } else {
        arrivalTime = input.arrivalTime;
        arrivalElapsed = elapsed;
      }
    }
  }

  // 2) Duraklar: kalkıştan sonra, kesin artan sırada ve varıştan önce olmalı.
  const rawStops = input.stops ?? [];
  let stops: TimingStop[] | undefined;
  let stopsUnverified: boolean | undefined;

  if (rawStops.length > 0) {
    let previousElapsed = 0;
    let problem: TimingIssue | undefined;

    for (const stop of rawStops) {
      const stopMinutes = hhmmToMinutes(stop.time);
      if (stopMinutes === null) {
        problem = {
          code: "STOPS_INVALID_TIME",
          message: `${stop.name} durağının saati "${stop.time}" geçerli değil`,
        };
        break;
      }
      const step = wrappedMinutesBetween(
        (depMinutes + previousElapsed) % 1440,
        stopMinutes
      );
      if (step === 0) {
        problem = {
          code: "STOPS_DUPLICATE_TIME",
          message: `${stop.name} durağı ${stop.time} ile aynı saatte`,
        };
        break;
      }
      if (step > MAX_WRAPPED_LEG_MINUTES || step >= 720) {
        problem = {
          code: "STOPS_OUT_OF_ORDER",
          message: `${stop.name} durağı ${stop.time}, rota sırasına göre geriye gidiyor`,
        };
        break;
      }
      previousElapsed += step;
      if (previousElapsed > MAX_PLAUSIBLE_TRIP_MINUTES) {
        problem = {
          code: "STOPS_OUT_OF_ORDER",
          message: `${stop.name} durağı toplam süreyi makul sınırın üstüne çıkarıyor`,
        };
        break;
      }
      if (arrivalElapsed !== undefined && previousElapsed >= arrivalElapsed) {
        problem = {
          code: "STOPS_AFTER_ARRIVAL",
          message: `${stop.name} durağı ${stop.time}, varış ${arrivalTime} saatinden sonra`,
        };
        break;
      }
    }

    if (problem) {
      issues.push(problem);
      stopsUnverified = true;
    } else {
      stops = rawStops;
    }
  }

  return { arrivalTime, stops, stopsUnverified, issues };
}

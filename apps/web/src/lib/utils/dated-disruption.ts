import type { TripDisruption } from "@/lib/types/announcement";
import { isVerificationFresh } from "@/lib/utils/announcement-evidence";
export function disruptionServiceDate(value?:string){
  const m=value?.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  return m?`${m[3]}-${m[2]}-${m[1]}`:value;
}

/** Belirsiz/tarihsiz/eski eşleşme başka günün seferine taşınamaz. */
export function confirmedDisruptionsForDate(disruptions: readonly TripDisruption[], serviceDate: string, nowMs=Date.now()) {
  const map = new Map<string, TripDisruption>();
  for (const d of disruptions) {
    const date = disruptionServiceDate(d.validDate);
    if (date !== serviceDate || d.confidence !== "CONFIRMED" || d.freshness !== "FRESH" || !isVerificationFresh(d.checkedAt, nowMs)) continue;
    if (!map.has(d.tripId) || d.kind === "CANCELLED") map.set(d.tripId, d);
  }
  return map;
}

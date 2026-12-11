import { OFFICIAL_SCHEDULES_DATA } from "@/lib/data/official-schedules";
import { getOperatorRecord } from "@/lib/data/operator-registry";
/** Yalnız eşleştirme algoritması için sentetik tarife kanıtı. Üretime yazılmaz.
 * Tarihî duyuru fixture'ı, bugünkü tarifenin gerçekten doğrulandığını kanıtlamaz. */
export function syntheticTariff(nowMs:number) {
  return OFFICIAL_SCHEDULES_DATA.map(t => ({ ...t, publicationStatus:undefined,
    verifiedAt:new Date(nowMs).toISOString(),
    sourceUrl:getOperatorRecord(t.operator)!.timetableEndpoints[0] }));
}

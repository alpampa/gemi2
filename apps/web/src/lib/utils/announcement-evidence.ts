import { getOperatorRecord } from "@/lib/data/operator-registry";
import type { OperatorAnnouncement } from "@/lib/types/announcement";

/** İşletmecinin açıkça tanımlanmış alan adları. Benzer alan adları kabul edilmez. */
const EXTRA_HOSTS: Record<string, string[]> = {
  "Mavi Marmara": ["durum.mavimarmara.net"],
  "İDO": ["api.ido.com.tr"],
};
export const ANNOUNCEMENT_VERIFICATION_MAX_AGE_MS = 15 * 60_000;

export function isOfficialAnnouncementUrl(operator: string, value: string): boolean {
  const record = getOperatorRecord(operator);
  if (!record) return false;
  try {
    const url = new URL(value);
    const host = url.hostname.replace(/^www\./, "");
    const official = new URL(record.officialWebsite).hostname.replace(/^www\./, "");
    return url.protocol === "https:" && !url.username && !url.password && !url.port &&
      (host === official || (EXTRA_HOSTS[operator] ?? []).includes(host));
  } catch { return false; }
}

export function isVerificationFresh(checkedAt: string | undefined, nowMs = Date.now()): boolean {
  if (!checkedAt || !/(?:Z|[+-]\d{2}:\d{2})$/.test(checkedAt)) return false;
  const age = nowMs - Date.parse(checkedAt);
  return Number.isFinite(age) && age >= 0 && age <= ANNOUNCEMENT_VERIFICATION_MAX_AGE_MS;
}

export function hasAnnouncementEvidence(a: OperatorAnnouncement): boolean {
  return a.sourceVerified && a.publishedAtSource === "SOURCE" &&
    Boolean(a.publishedAt) && isOfficialAnnouncementUrl(a.operator, a.sourceUrl);
}

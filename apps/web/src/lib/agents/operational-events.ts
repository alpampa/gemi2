import type { OperatorAnnouncement } from "@/lib/types/announcement";
import { hasAnnouncementEvidence, isVerificationFresh, isOfficialAnnouncementUrl } from "@/lib/utils/announcement-evidence";
import { announcementMatchesCategory, isAnnouncementCurrent } from "@/lib/utils/announcement-filter";
import { classifyOperationalEffect, isWholeTripCancellation, operationalText, type OperationalEffectKind } from "@/lib/utils/operational-effect";

export type EventVerificationStatus = "ACTIVE_VERIFIED" | "PENDING_VERIFICATION" | "SOURCE_UNAVAILABLE" | "STALE_DATA" | "CONFLICTING_EVIDENCE" | "EXPIRED" | "RESUMED";
export interface EventEvidence {
  announcementId: string; url: string; checkedAt: string; contentHash: string;
}
export interface EventVersion {
  at: string; title: string; body: string; effect: OperationalEffectKind; contentHash: string;
}
export interface OperationalEvent {
  id: string; operator: string; status: EventVerificationStatus;
  effect: OperationalEffectKind; categories: ("IC_HATLAR" | "ADALAR" | "BOGAZ" | "DIS_HATLAR")[];
  publishedAt?: string; firstSeenAt: string; lastVerifiedAt?: string;
  times: string[]; piers: string[]; evidence: EventEvidence[];
  versions: EventVersion[]; reviewReasons: string[]; canonicalContent: string;
}

/** İçerik anahtarıdır, güvenlik imzası değildir. Eşleştirmede tam metin de karşılaştırılır. */
export function contentKey(text: string): string {
  let a = 0x811c9dc5, b = 5381;
  for (let i=0; i<text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 16777619);
    b = Math.imul(b, 33) ^ text.charCodeAt(i);
  }
  return (a>>>0).toString(16)+(b>>>0).toString(16);
}
const PIER_NAMES = ["Kadıköy", "Beşiktaş", "Üsküdar", "Kabataş", "Bostancı", "Eminönü", "Karaköy", "Heybeliada", "Büyükada", "Burgazada", "Kınalıada", "Kartal", "Yalova", "Mudanya", "Armutlu", "Bandırma", "Çınarcık", "Esenköy", "Sarıyer", "Rumeli Kavağı", "Anadolu Kavağı", "Aşiyan", "Emirgan", "Beykoz"];
const CATEGORIES = ["IC_HATLAR", "ADALAR", "BOGAZ", "DIS_HATLAR"] as const;

export function eventStatusAt(event: OperationalEvent, nowMs: number): EventVerificationStatus {
  if (event.status === "SOURCE_UNAVAILABLE" || event.status === "PENDING_VERIFICATION" || event.status === "CONFLICTING_EVIDENCE") return event.status;
  if (event.status === "EXPIRED") return "EXPIRED";
  if (!isVerificationFresh(event.lastVerifiedAt, nowMs)) return "STALE_DATA";
  return event.status;
}

/** Bir başarılı turda okunan kayıtlar. Yokluk, yeniden başlama kanıtı değildir. */
export function reconcileOperationalEvents(input: {
  previous: readonly OperationalEvent[];
  announcements: readonly OperatorAnnouncement[];
  coverage: readonly { operator: string; status: string; checkedAt?: string }[];
  nowMs: number;
}): OperationalEvent[] {
  const at = new Date(input.nowMs).toISOString();
  const events: OperationalEvent[] = structuredClone([...input.previous]);
  const reports = new Map(input.coverage.map(c => [c.operator,c]));
  const observed = new Set<string>();
  const contradictory = new Set<string>();
  for (const a of input.announcements) {
    const report = reports.get(a.operator);
    if (report?.status !== "SCANNED") continue;
    const canonicalContent = operationalText(a.body || a.title);
    let event = events.find(e => e.operator === a.operator && (
      (e.canonicalContent === canonicalContent && e.publishedAt === a.publishedAt) ||
      e.evidence.some(s => s.announcementId === a.id && s.url === a.sourceUrl)));
    const text = [a.title, a.body].filter(Boolean).join(" ");
    const effect = classifyOperationalEffect(text);
    const hash = contentKey(text);
    const categories = CATEGORIES.filter(c => announcementMatchesCategory(a,c));
    const reasons: string[] = [];
    if (!hasAnnouncementEvidence(a)) reasons.push("Resmî kaynak veya kaynak yayın tarihi doğrulanamadı.");
    if (effect === "UNCERTAIN") reasons.push("Operasyonel etki belirsiz.");
    if (!categories.length) reasons.push("Güzergâh kategorisi doğrulanamadı.");
    const checkedAt = a.checkedAt ?? report.checkedAt;
    if (!isVerificationFresh(checkedAt, input.nowMs)) reasons.push("Son gerçek kontrol damgası yok veya süresi dolmuş.");
    const current = isAnnouncementCurrent(a,input.nowMs);
    const status: EventVerificationStatus = !hasAnnouncementEvidence(a) ? "PENDING_VERIFICATION" : !current ? "EXPIRED" : reasons.length ? "PENDING_VERIFICATION" : effect === "RESUMED_SERVICE" ? "RESUMED" : "ACTIVE_VERIFIED";
    if (!event) {
      event = { id: "event-"+contentKey(a.operator+"|"+a.sourceUrl+"|"+a.id), operator:a.operator,
        status, effect, categories:[...categories], publishedAt:a.publishedAt,
        firstSeenAt:at, times:[], piers:[], evidence:[], versions:[], reviewReasons:[], canonicalContent };
      events.push(event);
    }
    if (observed.has(event.id) && (event.canonicalContent !== canonicalContent || event.effect !== effect)) contradictory.add(event.id);
    observed.add(event.id);
    event.status = status; event.effect = effect; event.categories = [...categories];
    event.publishedAt = a.publishedAt; event.canonicalContent = canonicalContent;
    event.reviewReasons = reasons;
    if (hasAnnouncementEvidence(a) && isVerificationFresh(checkedAt,input.nowMs)) event.lastVerifiedAt = checkedAt;
    event.times = [...new Set(text.match(/\b(?:[01]\d|2[0-3]):[0-5]\d\b/g) ?? [])];
    event.piers = PIER_NAMES.filter(p => operationalText(text).includes(operationalText(p)))
      .sort((a,b) => operationalText(text).indexOf(operationalText(a))-operationalText(text).indexOf(operationalText(b)));
    for (const url of new Set([a.sourceUrl,...(a.evidenceUrls ?? [])])) {
      if (!isOfficialAnnouncementUrl(a.operator,url)) continue;
      const evidence = { announcementId:a.id, url, checkedAt: checkedAt ?? "", contentHash:hash };
      const index = event.evidence.findIndex(s => s.url === url && s.announcementId === a.id);
      if (index < 0) event.evidence.push(evidence); else event.evidence[index] = evidence;
    }
    event.evidence = event.evidence.slice(-20);
    if (event.versions.at(-1)?.contentHash !== hash) {
      event.versions.push({ at, title:a.title, body:a.body ?? "", effect, contentHash:hash });
      event.versions = event.versions.slice(-10);
    }
  }
  for (const event of events) {
    const report = reports.get(event.operator);
    if (report?.status === "FAILED") event.status = "SOURCE_UNAVAILABLE";
    else if (report?.status === "SCANNED" && !observed.has(event.id) && event.status !== "EXPIRED") {
      event.status = "PENDING_VERIFICATION";
      event.reviewReasons = ["Duyuru bu turda görülmedi. Kaldırılma, seferin yeniden başladığını kanıtlamaz."];
    } else if (!report) event.status = eventStatusAt(event,input.nowMs);
  }
  for (const event of events) if (contradictory.has(event.id)) {
    event.status="CONFLICTING_EVIDENCE";
    event.reviewReasons=["Aynı kaynak kimliği bu turda farklı içerikler taşıyor; insan incelemesi gerekir."];
  }
  // Aynı tarih, yönlü iskele dizisi ve saat kapsamındaki iptal/yeniden başlama
  // çelişir. İskele/saat belirtilmeyen metinleri tahminle birleştirmeyiz.
  for (const event of events.filter(e => observed.has(e.id))) {
    if (event.piers.length < 2 || !event.times.length) continue;
    const peers = events.filter(e => observed.has(e.id) && e.id !== event.id && e.operator === event.operator &&
      e.publishedAt === event.publishedAt && e.piers.join("|") === event.piers.join("|") && e.times.join("|") === event.times.join("|"));
    if (peers.some(e => (isWholeTripCancellation(e.effect) && event.effect === "RESUMED_SERVICE") ||
        (isWholeTripCancellation(event.effect) && e.effect === "RESUMED_SERVICE"))) {
      event.status = "CONFLICTING_EVIDENCE";
      event.reviewReasons = ["Aynı sefer kapsamı için iptal ve yeniden başlama kanıtları çelişiyor. İnsan incelemesi gerekir."];
    }
  }
  return events.sort((a,b) => b.firstSeenAt.localeCompare(a.firstSeenAt)).slice(0,200);
}

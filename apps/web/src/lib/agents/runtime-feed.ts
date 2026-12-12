import { z } from "zod";
import { rawOfficialTripSchema } from "@/lib/data/schema";
import type { RawOfficialTrip } from "@/lib/data/official-schedules";
import type { AnnouncementsSnapshotFile } from "@/lib/agents/data-snapshot-store";
import type { TripDisruption } from "@/lib/types/announcement";
import { isOfficialAnnouncementUrl } from "@/lib/utils/announcement-evidence";
import type { OperationalEvent } from "./operational-events";
import type { ChangeEvent, MonitorPrevState, OperatorHealth } from "./monitor-types";

// Sabit depo, yetkili toplayıcı. Asıl kanıt her kayıttaki resmî işletmeci URL'sidir.
const RUNTIME_REPOSITORY = "https://raw.githubusercontent.com/alpampa/gemi2/";
export const RUNTIME_FEED_BASE = RUNTIME_REPOSITORY + "codex/runtime-data/";
const RUNTIME_REFERENCE = "https://api.github.com/repos/alpampa/gemi2/git/ref/heads/codex/runtime-data";
export interface TariffCheck {
  operator: string; sourceUrl: string; checkedAt: string; lastSuccessfulUpdate?: string;
  status: "VERIFIED" | "FAILED" | "REVIEW_REQUIRED"; recordCount: number;
  contentHash?: string; previousHash?: string; note?: string;
  route?: string;
  request?: { method:"POST"; parameters:Record<string,string> };
}
export interface TariffFeed {
  schemaVersion: 1; generatedAt: string; managedOperators: string[];
  trips: RawOfficialTrip[]; checks: TariffCheck[];
  review: { id: string; operator: string; sourceUrl: string; reason: string; checkedAt: string }[];
}
export type MonitorFeed = AnnouncementsSnapshotFile & { schemaVersion: 1; history: ChangeEvent[]; events: OperationalEvent[]; prev: MonitorPrevState; health: OperatorHealth[]; lastConfirmedDisruptions?:TripDisruption[] };
const timestamp = z.string().datetime({ offset: true });
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v=>{const parsed=new Date(v+"T00:00:00Z");return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===v;});
const tariffSchema = z.object({
  schemaVersion: z.literal(1), generatedAt: timestamp, managedOperators: z.array(z.string()).max(40),
  checks: z.array(z.object({ operator: z.string(), sourceUrl: z.string().url(), checkedAt: timestamp,
    lastSuccessfulUpdate: timestamp.optional(), status: z.enum(["VERIFIED", "FAILED", "REVIEW_REQUIRED"]),
    recordCount: z.number().int().nonnegative(), contentHash: z.string().optional(), previousHash: z.string().optional(), note: z.string().optional(),
    route:z.string().optional(),request:z.object({method:z.literal("POST"),parameters:z.record(z.string(),z.string())}).optional() })).max(300),
  trips: z.array(rawOfficialTripSchema.safeExtend({ serviceDate: date.optional(), effectiveFrom: date.optional(), effectiveUntil: date.optional(),
    validityKind:z.enum(["SOURCE_DATE","SOURCE_PERIOD","CHECKED_DAY"]).optional(),
    sourceVoyageId: z.string().optional(), operationalStatus: z.enum(["CANCELLED", "NORMAL", "UNKNOWN"]).optional(),
    operationalCheckedAt: timestamp.optional(), sourceContentHash: z.string().optional(), lastSuccessfulUpdate: timestamp.optional(),
    publicationStatus:z.literal("QUARANTINED").optional(),quarantineReason:z.string().optional() })).max(30000),
  review: z.array(z.object({ id: z.string(), operator: z.string(), sourceUrl: z.string().url(), reason: z.string(), checkedAt: timestamp })).max(1000),
});
export function validateTariffFeed(value: unknown, nowMs: number): TariffFeed | null {
  const result = tariffSchema.safeParse(value);
  if (!result.success) return null;
  const feed = result.data;
  const age = nowMs - Date.parse(feed.generatedAt);
  if (age < 0 || age > 36 * 3600000) return null;
  const checks = new Set(feed.checks.filter(c => c.status === "VERIFIED" && isOfficialAnnouncementUrl(c.operator, c.sourceUrl))
    .map(c => c.operator + "|" + c.sourceUrl + "|" + c.checkedAt + "|" + (c.contentHash??"")));
  feed.trips = feed.trips.filter(r => isOfficialAnnouncementUrl(r.operator, r.sourceUrl ?? "") &&
    checks.has(r.operator + "|" + r.sourceUrl + "|" + r.verifiedAt + "|" + (r.sourceContentHash??"")) && Date.parse(r.verifiedAt ?? "") <= nowMs);
  return feed as TariffFeed;
}
const cache = new Map<string, { at: number; value: unknown }>();
const pending = new Map<string, Promise<unknown>>();
let revision: { at: number; sha: string | null } | undefined;
let pendingRevision: Promise<string | null> | undefined;

/** GitHub Raw dal adresinin CDN süresi eski kontrolü dakikalarca döndürebilir. */
function getRuntimeRevision(): Promise<string | null> {
  if (revision && Date.now() - revision.at < 60_000) return Promise.resolve(revision.sha);
  if (pendingRevision) return pendingRevision;
  pendingRevision = (async () => {
    let sha: string | null = null;
    try {
      const response = await fetch(RUNTIME_REFERENCE, { next: { revalidate: 60 }, redirect: "error", signal: AbortSignal.timeout(4000) });
      if (response.ok) {
        const value: unknown = (await response.json()).object?.sha;
        if (typeof value === "string" && /^[a-f0-9]{40}$/.test(value)) sha = value;
      }
    } catch { /* Dal adresi kullanılır. Satırların özgün tazelik sınırı yine geçerlidir. */ }
    revision = { at: Date.now(), sha };
    return sha;
  })().finally(() => { pendingRevision = undefined; });
  return pendingRevision;
}
export async function readRuntimeFile(name: "tariffs.json" | "monitor.json" | "discovery.json" | "review-decisions.json"): Promise<unknown> {
  if (process.env.NODE_ENV === "test") return null;
  const old = cache.get(name);
  if (old && Date.now() - old.at < 30_000) return old.value;
  if (pending.has(name)) return pending.get(name)!;
  const request = (async () => {
    try {
      if (process.env.GEMI_RUNTIME_DATA_DIR && !process.env.VERCEL) {
        const { readFile } = await import("node:fs/promises");
        const { join } = await import("node:path");
        return JSON.parse(await readFile(join(process.env.GEMI_RUNTIME_DATA_DIR, name), "utf8")) as unknown;
      }
      const sha = await getRuntimeRevision();
      const url = sha ? RUNTIME_REPOSITORY + sha + "/" + name : RUNTIME_FEED_BASE + name;
      const res = await fetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(6000) });
      if (!res.ok || Number(res.headers.get("content-length") ?? 0) > 12_000_000) return null;
      const text = await res.text();
      if (text.length > 12_000_000) return null;
      const value: unknown = JSON.parse(text);
      cache.set(name, { at: Date.now(), value }); return value;
    } catch { return null; }
    finally { pending.delete(name); }
  })();
  pending.set(name, request); return request;
}
export async function readRuntimeTariffs(nowMs = Date.now()) {
  return validateTariffFeed(await readRuntimeFile("tariffs.json"), nowMs);
}
const monitorSchema = z.object({ schemaVersion:z.literal(1),generatedAt:timestamp,
  sources:z.array(z.object({operator:z.string(),sourceUrl:z.string().url(),fetchedAt:timestamp,
    announcements:z.array(z.object({id:z.string(),operator:z.string(),title:z.string(),body:z.string().optional(),
      type:z.enum(["CANCELLATION","CANCELLED_TRIPS","SCHEDULE_CHANGE","INFO","EXTRA_SERVICE","WEATHER","RESUMED_SERVICE"]),
      sourceUrl:z.string().url(),sourceVerified:z.boolean(),publishedAt:z.string().optional(),
      publishedAtSource:z.enum(["SOURCE","SCAN_DAY"]).optional(),checkedAt:timestamp.optional(),
      ongoing:z.boolean().optional(),sourceVoyageId:z.string().optional(),
      categories:z.array(z.enum(["IC_HATLAR","BOGAZ","ADALAR","DIS_HATLAR"])).optional(),
    }).passthrough()).max(3000) })).max(40),
  coverage:z.array(z.object({operator:z.string(),status:z.enum(["SCANNED","FAILED","NO_SOURCE"]),checkedAt:timestamp.optional(),partial:z.boolean().optional()}).passthrough()).max(40),
}).passthrough();
export async function readRuntimeMonitor(nowMs=Date.now(),maxAgeMs=15*60_000):Promise<MonitorFeed|null> {
  const result=monitorSchema.safeParse(await readRuntimeFile("monitor.json"));
  if(!result.success)return null;
  const age=nowMs-Date.parse(result.data.generatedAt);
  if(age<0||age>maxAgeMs)return null;
  for(const source of result.data.sources)source.announcements=source.announcements.filter(a=>isOfficialAnnouncementUrl(a.operator,a.sourceUrl));
  return result.data as unknown as MonitorFeed;
}

export async function readReviewedDiscovery(){
 const [raw,decisions]=await Promise.all([readRuntimeFile("discovery.json"),readRuntimeFile("review-decisions.json")]);
 const parsed=z.object({generatedAt:timestamp,candidates:z.array(z.object({id:z.string(),label:z.string(),url:z.string().url(),foundOn:z.string().url(),reason:z.string(),status:z.string()}).passthrough()).max(2000)}).passthrough().safeParse(raw);
 if(!parsed.success)return null;
 const reviewed=z.array(z.object({candidateId:z.string(),url:z.string(),foundOn:z.string(),status:z.string(),actor:z.string(),at:timestamp})).safeParse(decisions);
 const last=new Map((reviewed.success?reviewed.data:[]).map(d=>[d.candidateId,d]));
 return {...parsed.data,candidates:parsed.data.candidates.map(c=>{const d=last.get(c.id);return d&&d.url===c.url&&d.foundOn===c.foundOn?{...c,status:d.status,reviewedAt:d.at,reviewer:d.actor}:c;})};
}

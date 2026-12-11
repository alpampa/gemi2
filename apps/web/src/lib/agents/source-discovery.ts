import { load } from "cheerio";
import { OPERATOR_REGISTRY } from "@/lib/data/operator-registry";
import { ANNOUNCEMENT_SOURCES } from "@/lib/agents/announcements-agent";
import { isOfficialAnnouncementUrl } from "@/lib/utils/announcement-evidence";
import { contentKey } from "@/lib/agents/operational-events";
import { kvGetJson, kvSetJson } from "@/lib/agents/kv-store";

export type DiscoveryKind = "POPUP" | "BANNER" | "PDF" | "IMAGE" | "ARCHIVE" | "SOCIAL" | "JAVASCRIPT";
export interface DiscoveredChannel {
  url:string; kind:DiscoveryKind; context:string; status:"PENDING_VERIFICATION" | "OFFICIAL_LINK_ONLY";
}
export interface DiscoveryCheck {
  operator:string; url:string; checkedAt:string; status:"CHECKED" | "UNAVAILABLE";
  contentHash?:string; changed?:boolean; error?:string; channels:DiscoveredChannel[];
}
export interface DiscoveryState { checks:DiscoveryCheck[]; history:{ at:string; operator:string; url:string; beforeHash?:string; afterHash:string }[] }
const KEY = "vapur:monitor:source-discovery";
export const SOURCE_DISCOVERY_INTERVAL_MS = 30*60_000;
export const SOURCE_POLL_INTERVAL_MS = 5*60_000;

/** Yalnız resmî kök sayfada gerçekten görülen adresler. Link, duyuru kanıtı değildir. */
export function discoverChannels(operator:string, html:string, baseUrl:string):DiscoveredChannel[] {
  const $ = load(html);
  const found:DiscoveredChannel[] = [];
  const add = (raw:string|undefined,kind:DiscoveryKind,context:string) => {
    if (!raw || raw.startsWith("data:") || raw.startsWith("javascript:")) return;
    try {
      const url = new URL(raw,baseUrl); url.hash="";
      const social = /^(www\.)?(facebook\.com|instagram\.com|x\.com|twitter\.com|youtube\.com)$/.test(url.hostname);
      if (url.protocol !== "https:" || url.username || url.password || url.port) return;
      if (!isOfficialAnnouncementUrl(operator,url.href) && !(kind === "SOCIAL" && social)) return;
      if (found.some(c => c.kind === kind && c.url === url.href)) return;
      found.push({ url:url.href,kind,context:context.replace(/\s+/g," ").trim().slice(0,500),status:kind === "SOCIAL" ? "OFFICIAL_LINK_ONLY" : "PENDING_VERIFICATION" });
    } catch { /* bozuk bağlantı doğrulanmaz */ }
  };
  $("a[href]").each((_,el) => {
    const href = $(el).attr("href") ?? ""; const label = $(el).text();
    if (/\.pdf(?:[?#]|$)/i.test(href)) add(href,"PDF",label);
    else if (/facebook\.com|instagram\.com|twitter\.com|x\.com|youtube\.com/i.test(href)) add(href,"SOCIAL",label);
    else if (/duyuru|haber|announcement|notices|iptal/i.test(href+label)) add(href,"ARCHIVE",label);
  });
  $("[role=dialog],.modal,[class*=popup],[id*=popup],[class*=banner],[class*=marquee],marquee").each((_,el) => {
    const node = $(el); const kind = /banner|marquee/i.test((node.attr("class") ?? "")+("tagName" in el ? el.tagName : "")) ? "BANNER" : "POPUP";
    const text = node.text().replace(/\s+/g," ").trim();
    if (/iptal|sefer|ugra|uğra|duyuru|cancel|voyage/i.test(text)) add(baseUrl,kind,text);
    node.find("img").each((__,img) => add($(img).attr("src"),"IMAGE",$(img).attr("alt") ?? text));
  });
  $("script[src]").each((_,el) => {
    const src = $(el).attr("src");
    if (/duyuru|popup|announcement|voyage/i.test(src ?? "")) add(src,"JAVASCRIPT","JavaScript kaynağı; DOM/API incelemesi gerekir.");
  });
  return found.slice(0,60);
}

export async function getSourceDiscovery():Promise<DiscoveryState> {
  return (await kvGetJson<DiscoveryState>(KEY)) ?? { checks:[], history:[] };
}
export function getSourceInventory() {
  return OPERATOR_REGISTRY.map(op => ({ operator:op.name, website:op.officialWebsite,
    // Bunlar aday tarife kaynaklarıdır, aktif güzergâh doğrulaması değildir.
    timetableSources:op.timetableEndpoints,
    channels:(ANNOUNCEMENT_SOURCES.find(s => s.operator === op.name)?.channels ?? []).map(c => ({ label:c.label,url:c.url,method:c.method ?? "GET" })),
    pollMinutes:SOURCE_POLL_INTERVAL_MS/60_000, discoveryMinutes:SOURCE_DISCOVERY_INTERVAL_MS/60_000,
    unsupported:["PDF/görsel metni otomatik yayımlanmaz; OCR ve insan doğrulaması gerekir.","Resmî sayfadan bağlantılanan sosyal hesap yalnız aday kanaldır; içerik API erişimi yapılandırılmadı.","JavaScript/ilk ziyaret popup kapsamı için tarayıcı incelemesi gerekir."],
  }));
}

/** Kritik tarama yolundan ayrı, düşük sıklıkta kaynak keşfi. CAPTCHA aşılmaz. */
export async function runSourceDiscovery(nowMs=Date.now()):Promise<DiscoveryState> {
  const previous = await getSourceDiscovery();
  const checks = await Promise.all(OPERATOR_REGISTRY.map(async op => {
    const old = previous.checks.find(c => c.operator === op.name);
    const age = nowMs-Date.parse(old?.checkedAt ?? "");
    if (Number.isFinite(age) && age>=0 && age<SOURCE_DISCOVERY_INTERVAL_MS) return old!;
    const checkedAt = new Date(nowMs).toISOString();
    try {
      let url=op.officialWebsite;
      let res:Response|undefined;
      for (let redirect=0;redirect<3;redirect++) {
        res=await fetch(url,{cache:"no-store",redirect:"manual",signal:AbortSignal.timeout(8_000)});
        if (res.status<300 || res.status>=400) break;
        const location=res.headers.get("location");
        const next=location ? new URL(location,url).href : "";
        if (!isOfficialAnnouncementUrl(op.name,next)) throw new Error("Resmî alan adı dışına yönlendirme doğrulanmadı.");
        url=next;
      }
      if (!res) throw new Error("Yanıt alınamadı.");
      if (!res.ok) throw new Error("HTTP "+res.status);
      if (!(res.headers.get("content-type") ?? "").toLowerCase().includes("text/html")) throw new Error("HTML kaynak biçimi doğrulanamadı.");
      const html = await res.text();
      if (html.length>2_000_000 || /just a moment|captcha|attention required|access denied/i.test(html)) throw new Error("İçerik okunamadı veya erişim doğrulaması gerekiyor.");
      const $=load(html); $("script,style").remove();
      const contentHash=contentKey($.root().text().replace(/\s+/g," ").trim());
      return { operator:op.name,url:op.officialWebsite,checkedAt,status:"CHECKED" as const,
        contentHash,changed:Boolean(old?.contentHash && old.contentHash!==contentHash),channels:discoverChannels(op.name,html,op.officialWebsite) };
    } catch(error) {
      return { operator:op.name,url:op.officialWebsite,checkedAt,status:"UNAVAILABLE" as const,
        error:error instanceof Error ? error.message : "Kaynak okunamadı",channels:old?.channels ?? [] };
    }
  }));
  const changes = checks.filter(c => c.changed && c.checkedAt === new Date(nowMs).toISOString()).map(c => ({ at:c.checkedAt,operator:c.operator,url:c.url,
    beforeHash:previous.checks.find(p => p.operator===c.operator)?.contentHash,afterHash:c.contentHash! }));
  const state={checks,history:[...changes,...previous.history].slice(0,100)};
  await kvSetJson(KEY,state);
  return state;
}

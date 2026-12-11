import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { load } from "cheerio";
import catalog from "@/lib/data/verified-source-catalog.json";
import { collectDailyTariffs, collectIdo, readOfficialSource, idoVoyagesUrl } from "./verified-tariff-sync";
import { scrapeAllAnnouncements } from "./announcements-agent";
import { reconcileOperationalEvents } from "./operational-events";
import { diffAnnouncementSets, buildPrevEntry } from "./announcement-monitor";
import { getIstanbulParts } from "@/lib/utils/istanbul-time";
import type { TariffFeed, MonitorFeed } from "./runtime-feed";
import type { ChangeEvent, OperatorHealth } from "./monitor-types";
import type { OperatorAnnouncement } from "@/lib/types/announcement";
import { matchAnnouncementsToTrips } from "./announcement-trip-matcher";

async function readJson<T>(file:string):Promise<T|null>{try{return JSON.parse(await readFile(file,"utf8")) as T;}catch{return null;}}
const hash=(text:string)=>createHash("sha256").update(text).digest("hex");

/** CLI/Actions toplayıcısı. Üretim istek yolunda dosya yazmaz. */
export async function collectRuntimeFiles(directory:string,mode:"monitor"|"daily"|"weekly") {
  await mkdir(directory,{recursive:true});
  const [oldTariffs,oldMonitor]=await Promise.all([readJson<TariffFeed>(join(directory,"tariffs.json")),readJson<MonitorFeed>(join(directory,"monitor.json"))]);
  let tariffs=mode==="daily"||!oldTariffs?await collectDailyTariffs(oldTariffs):oldTariffs;
  const [scan,ido]=await Promise.allSettled([scrapeAllAnnouncements(),collectIdo()]);
  if(scan.status==="rejected")throw new Error("Duyuru turu tamamlanamadı: "+String(scan.reason));
  const result=scan.value;
  const date=getIstanbulParts().dateStr;
  const at=new Date().toISOString();
  const dayTr=date.split("-").reverse().join(".");
  if(ido.status==="fulfilled") {
    const data=ido.value;
    tariffs={...tariffs,generatedAt:at,trips:[...tariffs.trips.filter(t=>t.operator!=="İDO"),...data.trips.map(t=>({...t,sourceContentHash:data.source.hash}))],
      checks:[...tariffs.checks.filter(c=>c.operator!=="İDO"),{operator:"İDO",sourceUrl:data.sourceUrl,checkedAt:data.source.checkedAt,lastSuccessfulUpdate:data.source.checkedAt,status:data.trips.length?"VERIFIED":"REVIEW_REQUIRED",recordCount:data.trips.length,contentHash:data.source.hash}]};
    const announcements:OperatorAnnouncement[]=data.trips.filter(t=>t.operationalStatus==="CANCELLED").map(t=>({id:"ido-status-"+t.sourceVoyageId,operator:"İDO",title:"İDO resmî sefer iptali",
      body:t.origin+" - "+t.destination+" "+t.departureTime+" seferi iptal edildi.",type:"CANCELLED_TRIPS",sourceUrl:data.sourceUrl,sourceVerified:true,publishedAt:dayTr,publishedAtSource:"SOURCE",checkedAt:data.source.checkedAt,sourceVoyageId:t.sourceVoyageId,categories:["DIS_HATLAR"]}));
    const source=result.snapshots.find(s=>s.operator==="İDO");
    if(source)source.announcements.push(...announcements);else result.snapshots.push({operator:"İDO",sourceUrl:data.sourceUrl,fetchedAt:data.source.checkedAt,announcements});
    // Genel duyuru kanalı başarısız olsa da tarihli sefer listesi kendi kapsamını kanıtlar.
    const coverage=result.coverage.find(c=>c.operator==="İDO");
    if(coverage){coverage.status="SCANNED";coverage.checkedAt=data.source.checkedAt;coverage.partial=true;coverage.note="Tarihli sefer durumu okundu; genel duyuru kanallarının tüm kapsamı doğrulanmış sayılmaz.";}
  } else {
    tariffs={...tariffs,trips:tariffs.trips.filter(t=>t.operator!=="İDO"),checks:[...tariffs.checks.filter(c=>c.operator!=="İDO"),{operator:"İDO",sourceUrl:idoVoyagesUrl(date),checkedAt:at,status:"FAILED",recordCount:0,note:String(ido.reason)}]};
  }
  const changes:ChangeEvent[]=[];const prev={...oldMonitor?.prev};
  const matched=matchAnnouncementsToTrips(result.snapshots.flatMap(s=>s.announcements),{trips:tariffs.trips,nowMs:Date.now()})
    .filter(d=>d.kind==="CANCELLED"&&d.confidence==="CONFIRMED");
  for(const d of matched){const trip=tariffs.trips.find(t=>t.id===d.tripId&&t.operator===d.operator);
    if(trip?.operationalStatus==="NORMAL"){
      trip.publicationStatus="QUARANTINED";trip.quarantineReason="Resmî tarihli sefer durumu ile iptal duyurusu çelişiyor.";
      tariffs.review.push({id:"conflict-"+trip.id,operator:trip.operator,sourceUrl:trip.sourceUrl!,checkedAt:at,reason:trip.quarantineReason});
    }
  }
  const confirmed=new Map((oldMonitor?.lastConfirmedDisruptions??[]).filter(d=>d.validDate===dayTr||d.validDate===date).map(d=>[d.operator+"|"+d.tripId,d]));
  for(const d of matched)confirmed.set(d.operator+"|"+d.tripId,{...d,freshness:"FRESH"});
  for(const trip of tariffs.trips)if(trip.operationalStatus==="NORMAL"&&!trip.publicationStatus)confirmed.delete(trip.operator+"|"+trip.id);
  const health:OperatorHealth[]=result.coverage.map(c=>{
    const old=oldMonitor?.health?.find(h=>h.operator===c.operator);
    const source=result.snapshots.find(s=>s.operator===c.operator);
    if(c.status==="SCANNED"&&source){changes.push(...diffAnnouncementSets(c.operator,oldMonitor?.prev?.[c.operator],source.announcements,at,!c.partial));prev[c.operator]=buildPrevEntry(source.announcements,c.checkedAt??source.fetchedAt);}
    if(c.status==="FAILED"&&old?.status!=="UNREACHABLE")changes.push({id:"source-failed-"+c.operator+"-"+at,at,operator:c.operator,type:"UNREACHABLE",sourceUrl:c.url,detail:"Resmî kaynak kontrolü başarısız; inceleme gerekiyor."});
    if(c.status==="SCANNED"&&old?.status==="UNREACHABLE")changes.push({id:"source-recovered-"+c.operator+"-"+at,at,operator:c.operator,type:"RECOVERED",sourceUrl:c.url,detail:"Resmî kaynak yeniden okunabildi."});
    return {operator:c.operator,status:c.status==="NO_SOURCE"?"NO_SOURCE":c.status==="SCANNED"?(c.partial?"DEGRADED":"OK"):"UNREACHABLE",lastCheckedAt:c.checkedAt??at,
      lastOkAt:c.status==="SCANNED"?c.checkedAt:old?.lastOkAt,consecutiveFailures:c.status==="FAILED"?(old?.consecutiveFailures??0)+1:0,
      lastError:c.error,note:c.note,announcementCount:source?.announcements.length??0,sourceUrl:c.url};
  });
  const monitor:MonitorFeed={schemaVersion:1,generatedAt:new Date().toISOString(),sources:result.snapshots,coverage:result.coverage,failures:result.failures,
    prev,health,lastConfirmedDisruptions:[...confirmed.values()],history:[...changes,...(oldMonitor?.history??[])].slice(0,500),
    events:reconcileOperationalEvents({previous:oldMonitor?.events??[],announcements:result.snapshots.flatMap(s=>s.announcements),coverage:result.coverage,nowMs:Date.now()})};
  // Her tur Git commit'iyle saklanır. Ekran penceresi sınırlıdır, tam eski/yeni geçmiş Git'te korunur.
  const tariffChanges=diffTariffRecords(oldTariffs,tariffs);
  const writes=[writeFile(join(directory,"tariffs.json"),JSON.stringify(tariffs,null,2)+"\n"),writeFile(join(directory,"monitor.json"),JSON.stringify(monitor,null,2)+"\n"),
    writeFile(join(directory,"latest-changes.json"),JSON.stringify({at,tariffChanges,announcementChanges:changes},null,2)+"\n")];
  if(mode==="weekly")writes.push(collectWeeklyDiscovery(directory));
  await Promise.all(writes);
  return {mode,at,tariffCount:tariffs.trips.length,tariffReviewCount:tariffs.review.length,coverage:result.coverage.map(c=>({operator:c.operator,status:c.status,partial:c.partial})),changes:changes.length};
}

/** Kontrol damgası değişikliği sefer saati değişikliği olarak raporlanmaz. */
export function diffTariffRecords(previous:TariffFeed|null,current:TariffFeed) {
  const value=(r:TariffFeed["trips"][number])=>({origin:r.origin,destination:r.destination,departureTime:r.departureTime,arrivalTime:r.arrivalTime,days:r.runsOnWeekdays,serviceDate:r.serviceDate,effectiveFrom:r.effectiveFrom,effectiveUntil:r.effectiveUntil,price:r.price,stops:r.stops,operationalStatus:r.operationalStatus,publicationStatus:r.publicationStatus});
  const before=new Map((previous?.trips??[]).map(t=>[t.operator+"|"+t.id,t]));
  const after=new Map(current.trips.map(t=>[t.operator+"|"+t.id,t]));
  return [...new Set([...before.keys(),...after.keys()])].flatMap(key=>{
    const old=before.get(key),next=after.get(key);if(JSON.stringify(old&&value(old))===JSON.stringify(next&&value(next)))return [];
    return [{key,sourceUrl:next?.sourceUrl??old?.sourceUrl,checkedAt:next?.verifiedAt??current.generatedAt,before:old?value(old):null,after:next?value(next):null}];
  });
}

async function collectWeeklyDiscovery(directory:string) {
  const old=await readJson<{checks:{url:string;hash?:string}[]}>(join(directory,"discovery.json"));
  const sources=[...catalog.registrySources,...catalog.operators.map(o=>o.source)];
  const checks=[];const candidates:{id:string;label:string;url:string;foundOn:string;checkedAt:string;status:string;reason:string}[]=catalog.pendingOperators.map(o=>({id:hash("dto|"+o.registryId).slice(0,24),label:o.registryId+" · "+o.legalName,url:catalog.registrySources[1],foundOn:catalog.registrySources[1],checkedAt:catalog.registryCheckedAt,status:"PENDING_ADMIN_APPROVAL",reason:"Araştırmada resmî oda kaydı görüldü; aktif hat ve güncel resmî işletmeci kaynağı doğrulanmalı."}));
  for(const url of sources){try{
    const source=await readOfficialSource(url,{},6_000_000);const $=load(source.text);$("script,style").remove();
    const text=$.root().text().replace(/\s+/g," ").trim();const contentHash=hash(text);
    checks.push({url,checkedAt:source.checkedAt,status:"CHECKED",hash:contentHash,previousHash:old?.checks.find(c=>c.url===url)?.hash});
    if(url.includes("denizticaretodasi.org.tr"))$("table tr").each((_,row)=>{
      const cells=$(row).find("td").map((__,cell)=>$(cell).text().replace(/\s+/g," ").trim()).get();
      if(cells.length<3||!/^\d+$/.test(cells[0])||!/istanbul|İstanbul|İSTANBUL|ISTANBUL/.test(cells.slice(2).join(" ")))return;
      const known=catalog.pendingOperators.some(o=>o.registryId===cells[0])||catalog.operators.some(o=>o.legal.includes(cells[0]));
      const existing=candidates.find(c=>c.id===hash("dto|"+cells[0]).slice(0,24));if(existing)existing.checkedAt=source.checkedAt;
      if(!known)candidates.push({id:hash("dto|"+cells[0]).slice(0,24),label:cells[0]+" · "+cells[1],url,foundOn:url,checkedAt:source.checkedAt,status:"PENDING_ADMIN_APPROVAL",reason:"Resmî oda kaydı; İstanbul adresi aktif İstanbul hattı veya güncel ruhsat kanıtı değildir. Şube/tüzel kişi ve resmî işletmeci kaynağı doğrulanmalı."});
    });
    $("a[href]").each((_,el)=>{const label=$(el).text().replace(/\s+/g," ").trim(),href=$(el).attr("href");if(!href||!/tarife|hatlar|sefer|sezon|yaz|kış|kooperatif|işletme|deniz/i.test(label+href))return;
      try{const link=new URL(href,url);if(link.protocol!=="https:"||link.username||link.password||link.port)return;
        candidates.push({id:hash(url+link.href).slice(0,24),label:label.slice(0,250),url:link.href,foundOn:url,checkedAt:source.checkedAt,status:"PENDING_ADMIN_APPROVAL",reason:"Resmî kaynakta bulunan bağlantı; aktif hat, saat veya ruhsat kanıtı sayılmaz."});}catch{/*bozuk bağlantı adayı oluşturulmaz*/}});
  }catch(e){checks.push({url,checkedAt:new Date().toISOString(),status:"FAILED",error:String(e)});}}
  await writeFile(join(directory,"discovery.json"),JSON.stringify({schemaVersion:1,generatedAt:new Date().toISOString(),checks,candidates,pendingOperators:catalog.pendingOperators},null,2)+"\n");
}

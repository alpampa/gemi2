import { createHash } from "node:crypto";
import { load } from "cheerio";
import catalog from "@/lib/data/verified-source-catalog.json";
import type { RawOfficialTrip } from "@/lib/data/official-schedules";
import type { TariffFeed, TariffCheck } from "./runtime-feed";
import { getIstanbulParts } from "@/lib/utils/istanbul-time";
import { makeVerifiedTrip, parseBeydenTimetable, parseIdoVoyages, parseSehirTimetable, parseBudoVoyages } from "./verified-tariff-parsers";
import { parseMaviMarmaraRouteHtml } from "./mavi-marmara-scraper";
import { parseTuryolTarifeHtml } from "./turyol-scraper";
import { parseAdalarSchedules, parseBesiktasKadikoySchedules, parseUskudarBesiktasSchedules, parseUskudarKabatasSchedules } from "./dentur-scraper";

export async function readOfficialSource(url: string, init: RequestInit = {}, maxBytes = 3_000_000) {
  const res = await fetch(url, { ...init, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(25000),
    headers: { "User-Agent": "Gemi2-Official-Source-Monitor/1.0", ...init.headers } });
  if (!res.ok) throw new Error("HTTP " + res.status);
  if (Number(res.headers.get("content-length") ?? 0) > maxBytes) throw new Error("Kaynak boyutu sınırı aşıldı");
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > maxBytes) throw new Error("Kaynak boyutu sınırı aşıldı");
  const text = new TextDecoder().decode(bytes);
  if (/captcha|just a moment|access denied|attention required/i.test(text.slice(0,3000))) throw new Error("Kaynak erişim doğrulaması istiyor");
  return { text, bytes, hash: createHash("sha256").update(bytes).digest("hex"), checkedAt: new Date().toISOString() };
}

export function idoVoyagesUrl(date: string) {
  return `https://api.ido.com.tr/idows/v2/ido/voyages?fromDate=${date}&toDate=${date}&lang=tr&curr=TRY`;
}
export async function collectIdo(date = getIstanbulParts().dateStr) {
  const sourceUrl = idoVoyagesUrl(date);
  const source = await readOfficialSource(sourceUrl);
  return { source, sourceUrl, ...parseIdoVoyages(JSON.parse(source.text), sourceUrl, source.checkedAt, date) };
}

type Task = { operator: RawOfficialTrip["operator"]; url: string; route?:string;request?:TariffCheck["request"];run: () => Promise<{ source: Awaited<ReturnType<typeof readOfficialSource>>; trips: RawOfficialTrip[]; review?: string[] }> };
export async function collectDailyTariffs(previous?: TariffFeed | null): Promise<TariffFeed> {
  const date = getIstanbulParts().dateStr;
  const trips: RawOfficialTrip[] = [], checks: TariffCheck[] = [], review: TariffFeed["review"] = [];
  const tasks: Task[] = [];
  const addReview = (operator: string, sourceUrl: string, reason: string, checkedAt: string) => review.push({ id: createHash("sha256").update(operator+sourceUrl+reason).digest("hex").slice(0,24), operator, sourceUrl, reason, checkedAt });
  let sehirPeriodVerified = false;
  try {
    const pdf = await readOfficialSource(catalog.sehirPeriod.url, {}, 25_000_000);
    sehirPeriodVerified = pdf.hash === catalog.sehirPeriod.sha256 && date >= catalog.sehirPeriod.effectiveFrom && date <= catalog.sehirPeriod.effectiveUntil;
    checks.push({ operator:"Şehir Hatları",sourceUrl:catalog.sehirPeriod.url,checkedAt:pdf.checkedAt,status:sehirPeriodVerified?"VERIFIED":"REVIEW_REQUIRED",recordCount:0,contentHash:pdf.hash });
    if (!sehirPeriodVerified) addReview("Şehir Hatları",catalog.sehirPeriod.url,"PDF değişti veya onaylı tarife dönemi sona erdi; yeni dönem insan incelemesi gerektiriyor.",pdf.checkedAt);
  } catch (e) { addReview("Şehir Hatları",catalog.sehirPeriod.url,String(e),new Date().toISOString()); }
  for (const route of catalog.routes.filter(r => r.operator === "Şehir Hatları" || r.operator === "Mavi Marmara")) {
    tasks.push({ operator:route.operator as RawOfficialTrip["operator"],url:route.url,run:async () => {
      const source = await readOfficialSource(route.url);
      if (route.operator === "Şehir Hatları") {
        if (!sehirPeriodVerified) throw new Error("Resmî PDF dönem kanıtı doğrulanamadı");
        const $=load(source.text),records=parseSehirTimetable(source.text,route.url,source.checkedAt);
        const numericRows=$("table tr.hours-tr,table tr.default-color:not(.table-head-text)").toArray().filter(row=>/\d{2}:\d{2}/.test($(row).text())).length;
        return { source, trips:records, review:records.length<numericRows?["Bazı satırların gün, biniş veya iskele istisnası güvenle ayrıştırılamadı; bu satırlar yayımlanmadı ve insan incelemesine bırakıldı."]:[] };
      }
      const parsed = parseMaviMarmaraRouteHtml(source.text);
      const slug = route.url.split("/").filter(Boolean).at(-1)!;
      const routeNames: Record<string,string> = {bostanci:"Bostancı",buyukada:"Büyükada",heybeliada:"Heybeliada",burgazada:"Burgazada",kinaliada:"Kınalıada",besiktas:"Beşiktaş",kabatas:"Kabataş",eminonu:"Eminönü"};
      const [from,to] = slug.split("-").map(x=>routeNames[x]);
      const $=load(source.text);$("script,style").remove();
      const text=$.root().text().replace(/\s+/g," ").toLocaleLowerCase("tr");
      const starDays = /hafta son|cumartesi ve pazar/.test(text) ? [1,2,3,4,5] : /pazar.*(?:yapılmaz|yapilmaz)/.test(text) ? [1,2,3,4,5,6] : null;
      if (!from || !to || !parsed.seasonLabel?.includes(date.slice(0,4))) throw new Error("Hat veya güncel sezon başlığı doğrulanamadı");
      const records = parsed.rows.flatMap(row => {
        if (row.starred && !starDays) return [];
        const trip=makeVerifiedTrip({operator:"Mavi Marmara",origin:from,destination:to,departureTime:row.time,days:row.starred?starDays!:[1,2,3,4,5,6,7],sourceUrl:route.url,checkedAt:source.checkedAt,serviceDate:date});
        return trip?[trip]:[];
      });
      return {source,trips:records,review:parsed.rows.some(r=>r.starred)&&!starDays?["Yıldızlı sefer günleri doğrulanamadı; bu satırlar yayımlanmadı."]:[]};
    }});
  }
  for (const def of catalog.turyol) tasks.push({operator:"Turyol",url:"https://www.turyol.com/Home/Tarifeler",route:def.origin+" → "+def.destination,
    request:{method:"POST",parameters:{MainHatTuruId:def.mainHatTuruId,TarifeKalkisId:def.kalkisVal,TarifeVarisId:def.varisId}},run:async()=>{
    const url="https://www.turyol.com/Home/Tarifeler";
    const source=await readOfficialSource(url,{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({MainHatTuruId:def.mainHatTuruId,TarifeKalkisId:def.kalkisVal,TarifeVarisId:def.varisId})});
    const parsed=parseTuryolTarifeHtml(source.text);
    const times=new Set([...parsed.weekdayTimes,...parsed.saturdayTimes,...parsed.sundayTimes]);
    const records=[...times].flatMap(time=>{
      const days=[...(parsed.weekdayTimes.includes(time)?[1,2,3,4,5]:[]),...(parsed.saturdayTimes.includes(time)?[6]:[]),...(parsed.sundayTimes.includes(time)?[7]:[])];
      const trip=makeVerifiedTrip({operator:"Turyol",origin:def.origin,destination:def.destination,departureTime:time,days,sourceUrl:url,checkedAt:source.checkedAt,serviceDate:date});
      if (trip) { trip.id += "-"+def.kalkisVal+"-"+def.varisId; if(parsed.price){trip.price=parsed.price;trip.priceSource="official-operator";} }
      return trip?[trip]:[];
    });return {source,trips:records};
  }});
  const dentur = [{slug:"besiktaskadikoy",parse:parseBesiktasKadikoySchedules},{slug:"adalar",parse:parseAdalarSchedules},{slug:"uskudar-besiktas",parse:parseUskudarBesiktasSchedules},{slug:"uskudar-kabatas",parse:parseUskudarKabatasSchedules}];
  for(const def of dentur) {
    const url="https://www.denturavrasya.com/tr-TR/hatlarimiz/"+def.slug;
    tasks.push({operator:"Dentur Avrasya",url,run:async()=>{
      const source=await readOfficialSource(url); const records=def.parse(source.text);
      const result=records.flatMap(row=>{
        const days=({WEEKDAY:[1,2,3,4,5],WEEKDAY_SAT:[1,2,3,4,5,6],SATURDAY:[6],SUNDAY:[7],WEEKEND:[6,7]})[row.dayType];
        const trip=makeVerifiedTrip({operator:"Dentur Avrasya",origin:row.origin,destination:row.destination,departureTime:row.departureTime,days,sourceUrl:url,checkedAt:source.checkedAt,serviceDate:date,arrivalTime:row.arrivalTime});
        if(trip){trip.isContinuous=row.isContinuous;trip.continuousUntil=row.continuousUntil;trip.serviceFrequencyLabel=row.serviceFrequencyLabel;trip.serviceWindows=row.serviceWindows;trip.stops=row.stops;if(row.price){trip.price=row.price;trip.priceSource="official-operator";}}
        return trip?[trip]:[];
      });return {source,trips:result};
    }});
  }
  const beyden="https://www.beyden.net/TAR%C4%B0FELER/";
  tasks.push({operator:"Beyden",url:beyden,run:async()=>{const source=await readOfficialSource(beyden);return {source,trips:parseBeydenTimetable(source.text,beyden,source.checkedAt,date),review:["Beykoz–Sarıyer tablosunun çalışma günleri açık değil; saatler incelemede."]};}});
  const idoUrl=idoVoyagesUrl(date);
  tasks.push({operator:"İDO",url:idoUrl,run:async()=>collectIdo(date)});
  // Kimlikler 11.12.2026'da resmî VoyageTime sayfasının GetTerminalList yanıtından görüldü.
  for(const [origin,destination,from,to] of [
    ["Mudanya","Kabataş","77c36df0-b308-e211-9b8d-a526e1ea2306","78c36df0-b308-e211-9b8d-a526e1ea2306"],
    ["Kabataş","Mudanya","78c36df0-b308-e211-9b8d-a526e1ea2306","77c36df0-b308-e211-9b8d-a526e1ea2306"],
  ]) {
    const url="https://budo.burulas.com.tr/tr/Budo/GetSeferSaatleri";
    tasks.push({operator:"BUDO",url,route:origin+" → "+destination,request:{method:"POST",parameters:{Nereden:from,Nereye:to}},run:async()=>{
      const source=await readOfficialSource(url,{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({Nereden:from,Nereye:to})});
      return {source,trips:parseBudoVoyages(JSON.parse(source.text),origin,destination,url,source.checkedAt)};
    }});
  }
  // Afişin eski elle girilmiş sürümündeki yıldız/gün hataları yeniden kullanılmaz.
  tasks.push({operator:"Prens Tur",url:catalog.prensDocument.url,run:async()=>{
    const home=await readOfficialSource("https://prenstur.net/");
    if(!home.text.includes("2026-2027-kis-tarifesi.jpeg")){
      const $=load(home.text);let article:string|undefined;
      $("a[href]").each((_,a)=>{if(/2026.?2027.*kış/.test($(a).text().toLocaleLowerCase("tr"))){const url=new URL($(a).attr("href")??"","https://prenstur.net/");if(url.hostname==="prenstur.net"&&url.protocol==="https:")article=url.href;}});
      if(!article)throw new Error("Onaylı tarife yazısı resmî ana sayfada bulunamadı");
      const page=await readOfficialSource(article);
      if(!page.text.includes("2026-2027-kis-tarifesi.jpeg"))throw new Error("Onaylı afiş artık güncel resmî tarife yazısında bağlantılanmıyor");
    }
    const source=await readOfficialSource(catalog.prensDocument.url);
    if(source.hash!==catalog.prensDocument.sha256)throw new Error("Tarife görseli değişti; insan doğrulaması gerekiyor");
    const out=["06:20|06:45|06:55","07:15|07:40|07:50","08:00|08:25|08:35","08:30|08:55|09:05","09:00|09:25|09:35","09:30|09:55|10:05","10:30|10:55|11:05","11:30|11:55|12:05","12:30|12:55|13:05","13:30|13:55|14:05","14:30|14:55|15:05","15:30|15:55|16:05","16:00|16:25|16:35","16:30|16:55|17:05","17:00|17:25|17:35","17:30|17:55|18:05","18:30|18:55|19:05","19:30|19:55|20:05","20:30|20:55|21:05"];
    const back=["07:00|07:15|07:40","08:00|08:15|08:40","08:40|08:55|09:20","09:10|09:25|09:55","09:40|09:55|10:20","10:10|10:25|10:55","11:10|11:25|11:55","12:10|12:25|12:55","13:10|13:25|13:55","14:10|14:25|14:55","15:10|15:25|15:55","16:10|16:25|16:55","16:45|17:00|17:30","17:10|17:30|18:00","17:50|18:00|18:30","18:10|18:25|18:55","19:10|19:25|19:55","20:10|20:25|20:55","21:10|21:25|21:55"];
    const result:RawOfficialTrip[]=[];
    for(const [direction,rows] of [["out",out],["back",back]] as const)rows.forEach((row,index)=>{
      const [fromTime,middleTime,toTime]=row.split("|");const days=[0,2,4].includes(index)?[1,2,3,4,5]:[1,2,3,4,5,6,7];
      const trip=makeVerifiedTrip({operator:"Prens Tur",origin:direction==="out"?"Kartal":"Heybeliada",destination:direction==="out"?"Heybeliada":"Kartal",departureTime:fromTime,arrivalTime:toTime,days,sourceUrl:catalog.prensDocument.url,checkedAt:source.checkedAt,serviceDate:date});
      if(trip){trip.stops=[{name:"Büyükada",time:middleTime}];result.push(trip);}
    });return {source,trips:result};
  }});
  let index=0;
  await Promise.all([0,1,2].map(async()=>{while(index<tasks.length){const task=tasks[index++];const attemptedAt=new Date().toISOString();try{
    const result=await task.run(); if(!result.trips.length)throw new Error("Saat/gün/yön tablosu doğrulanamadı; HTTP erişimi yeterli değildir");
    trips.push(...result.trips.map(r=>({...r,sourceContentHash:result.source.hash})));
    checks.push({operator:task.operator,sourceUrl:task.url,route:task.route,request:task.request,checkedAt:result.source.checkedAt,lastSuccessfulUpdate:result.source.checkedAt,status:"VERIFIED",recordCount:result.trips.length,contentHash:result.source.hash,
      previousHash:previous?.checks.find(c=>c.operator===task.operator&&c.sourceUrl===task.url&&c.route===task.route)?.contentHash});
    for(const reason of result.review??[])addReview(task.operator,task.url,reason,result.source.checkedAt);
  }catch(e){const old=previous?.checks.find(c=>c.operator===task.operator&&c.sourceUrl===task.url&&c.route===task.route);checks.push({operator:task.operator,sourceUrl:task.url,route:task.route,request:task.request,checkedAt:attemptedAt,lastSuccessfulUpdate:old?.lastSuccessfulUpdate,status:"FAILED",recordCount:0,note:e instanceof Error?e.message:String(e)});addReview(task.operator,task.url,(task.route?task.route+": ":"")+String(e),attemptedAt);}}}));
  addReview("BUDO","https://budo.burulas.com.tr/tr/Budo/VoyageTime","Resmî terminal seçicisinde İhlas/Armutlu bulundu; yeni yönler yönetici onayı ve tarihli sorgu doğrulaması bekliyor.",new Date().toISOString());
  return {schemaVersion:1,generatedAt:new Date().toISOString(),managedOperators:catalog.operators.map(o=>o.brand),trips,checks,review};
}

import { describe,it,expect } from "vitest";
import { classifyTrip,tripMatchesCategory } from "@/lib/utils/schedule-category";
import { confirmedDisruptionsForDate } from "@/lib/utils/dated-disruption";
import { makeVerifiedTrip,parseBeydenTimetable,parseIdoVoyages,parseSehirTimetable,parseBudoVoyages } from "../verified-tariff-parsers";
import { validateTariffFeed,type TariffFeed } from "../runtime-feed";
import { diffTariffRecords } from "../runtime-collector";
import { matchAnnouncementToTrips } from "../announcement-trip-matcher";
import { resolveDynamicTrip } from "@/lib/utils/dynamic-trip";
import type { TripDisruption } from "@/lib/types/announcement";

// Sentetik birim testleri. Üretim verisi veya gerçek dünya doğrulaması değildir.
const at="2026-12-11T12:00:00.000Z",now=Date.parse(at);
const url="https://www.beyden.net/TAR%C4%B0FELER/";
function feed():TariffFeed {
 const trip=makeVerifiedTrip({operator:"Beyden",origin:"Beykoz",destination:"Yeniköy",departureTime:"10:00",days:[1,2,3,4,5],sourceUrl:url,checkedAt:at,serviceDate:"2026-12-11"})!;
 return {schemaVersion:1,generatedAt:at,managedOperators:["Beyden"],trips:[trip],checks:[{operator:"Beyden",sourceUrl:url,checkedAt:at,status:"VERIFIED",recordCount:1}],review:[]};
}
describe("uç iskeleye göre tek kategori",()=>{
 it.each([
  ["Eminönü","Üsküdar","IC_HATLAR"],["Kadıköy","Beşiktaş","IC_HATLAR"],["Beykoz","Sarıyer","BOGAZ"],
  ["Kabataş","Büyükada","ADALAR"],["Büyükada","Yalova","DIS_HATLAR"],["Yalova","Kadıköy","DIS_HATLAR"],
  ["Pendik","Yalova","DIS_HATLAR"],["Kadıköy Yeni","Karaköy","IC_HATLAR"],
 ])("%s → %s: %s",(origin,destination,category)=>{
  const trip={origin,destination,category:"BOGAZ" as const};expect(classifyTrip(trip)).toBe(category);
  expect(["IC_HATLAR","ADALAR","BOGAZ","DIS_HATLAR"].filter(c=>tripMatchesCategory(trip,c as "ADALAR"))).toEqual([category]);
 });
 it("İstanbul dışı iki uç veya bilinmeyen uç yayımlanacak kategori üretmez",()=>{
  expect(classifyTrip({origin:"Eskihisar",destination:"Tavşanlı"})).toBeUndefined();
  expect(classifyTrip({origin:"Bilinmeyen",destination:"Kadıköy"})).toBeUndefined();
 });
});
describe("iptalin hizmet günü ve tazeliği",()=>{
 const d:TripDisruption={operator:"Beyden",tripId:"test-trip",kind:"CANCELLED",announcementId:"test",announcementTitle:"Test",validDate:"11.12.2026",confidence:"CONFIRMED",freshness:"FRESH",checkedAt:at};
 it("aynı saatin ertesi gününü etkilemez",()=>{
  expect(confirmedDisruptionsForDate([d],"2026-12-11",now).size).toBe(1);
  expect(confirmedDisruptionsForDate([d],"2026-12-12",now).size).toBe(0);
 });
 it("tarihsiz, belirsiz veya 15 dk süresi dolan eşleşmeyi reddeder",()=>{
  expect(confirmedDisruptionsForDate([{...d,validDate:undefined}],"2026-12-11",now).size).toBe(0);
  expect(confirmedDisruptionsForDate([{...d,confidence:"UNCERTAIN"}],"2026-12-11",now).size).toBe(0);
  expect(confirmedDisruptionsForDate([d],"2026-12-11",now+15*60000+1).size).toBe(0);
 });
 it("açık hizmet gününün 00:15 seferini akşam saatinde yarına taşımaz",()=>{
  const late=Date.parse("2026-12-11T20:30:00Z");
  const result=resolveDynamicTrip("Kadıköy","Beşiktaş","00:15","2026-12-11T00:15:00+03:00",undefined,undefined,late,undefined,undefined,"2026-12-11");
  expect(result.currentTargetIso).toContain("2026-12-11");expect(result.isExpired).toBe(true);
 });
});
describe("resmî tablo ayrıştırma sınırları",()=>{
 it("BUDO aynı saatli farklı günleri ayrı kimlikle saklar; geçersiz gün veya saat üretmez",()=>{
  const rows=[{voyageDate:"12.12.2026 - Cumartesi",voyageTimes:["08:00","25:00"]},{voyageDate:"13.12.2026 - Pazar",voyageTimes:["08:00"]},{voyageDate:"31.02.2026",voyageTimes:["08:00"]}];
  const trips=parseBudoVoyages(rows,"Kabataş","Mudanya","https://budo.burulas.com.tr/tr/Budo/GetSeferSaatleri",at);
  expect(trips).toHaveLength(2);expect(trips[0].id).not.toBe(trips[1].id);expect(trips[0]).toMatchObject({serviceDate:"2026-12-12",runsOnWeekdays:[6],category:"DIS_HATLAR"});
 });
 it("Beyden gün ve yön sütunlarını korur; günsüz Sarıyer tablosundan saat üretmez",()=>{
  const html='<table><tr><td colspan="4">BEYKOZ - YENİKÖY</td></tr><tr><td>BEYKOZ HAFTA İÇİ KALKIŞ</td><td>YENİKÖY HAFTA İÇİ KALKIŞ</td><td>BEYKOZ HAFTA SONU KALKIŞ</td><td>YENİKÖY HAFTA SONU KALKIŞ</td></tr><tr><td>06.40</td><td>07.00</td><td>07.00</td><td>-</td></tr></table><table><tr><td>BEYKOZ - SARIYER</td></tr><tr><td>06.45</td></tr></table>';
  const trips=parseBeydenTimetable(html,url,at,"2026-12-11");
  expect(trips).toHaveLength(3);expect(trips[1]).toMatchObject({origin:"Yeniköy",destination:"Beykoz",departureTime:"07:00",runsOnWeekdays:[1,2,3,4,5]});
  expect(trips[2].runsOnWeekdays).toEqual([6,7]);expect(trips.some(t=>t.destination==="Sarıyer")).toBe(false);
 });
 it("hafta içi başlığındaki 'Pazar yapılmaz' dipnotunu Pazar tarife başlığı sanmaz",()=>{
  const html='<h1>KADIKÖY - KABATAŞ</h1><table><tr><td class="table-head"><b>Sadece Hafta İçi</b><p>Cumartesi Pazar ve Resmi Tatil günleri yapılmaz</p></td></tr><tr class="table-head-text"><td>Kadıköy</td></tr><tr class="hours-tr"><td>07:10</td></tr></table>';
  const trips=parseSehirTimetable(html,"https://sehirhatlari.istanbul/tr/seferler/test",at);
  expect(trips).toHaveLength(1);expect(trips[0].runsOnWeekdays).toEqual([1,2,3,4,5]);expect(trips[0].destination).toBe("Kabataş");
 });
 it("hafta içi + cumartesi, ring yolcu bacağı ve işaretli satır ayrımı",()=>{
  const html='<h1>BOSTANCI ADALAR RİNG</h1><table><tr><td class="table-head"><b>HAFTA İÇİ VE CUMARTESİ GÜNLERİ</b></td></tr><tr class="table-head-text"><th>Bostancı</th><th>Büyükada</th><th>Bostancı</th></tr><tr class="hours-tr"><td>10:00</td><td>10:35</td><td>11:15</td></tr><tr class="hours-tr"><td>12:00*</td><td>12:35*</td><td>13:15*</td></tr></table>';
  const trips=parseSehirTimetable(html,"https://sehirhatlari.istanbul/tr/seferler/test",at);
  expect(trips).toHaveLength(1);expect(trips[0]).toMatchObject({origin:"Bostancı",destination:"Büyükada",arrivalTime:"10:35",category:"ADALAR",runsOnWeekdays:[1,2,3,4,5,6]});
 });
 it("resmî yıldız dipnotu hafta sonunu dışlar; biniş yasağı taşıyan satır incelemeye kalır",()=>{
  const html='<h1>KADIKÖY - KARAKÖY</h1><table><tr><td class="table-head"><strong>Hergün</strong><p>* Cumartesi Pazar ve Resmi Tatil günleri yapılmaz.</p><p>** Karaköy iskelesinde yolcu almaz.</p></td></tr><tr class="table-head-text"><th>Kadıköy</th><th>Karaköy</th></tr><tr class="default-color"><td>10:00 *</td><td>10:20 *</td></tr><tr class="default-color"><td>11:00 **</td><td>11:20 **</td></tr></table>';
  const trips=parseSehirTimetable(html,"https://sehirhatlari.istanbul/tr/seferler/test",at);
  expect(trips).toHaveLength(1);expect(trips[0].runsOnWeekdays).toEqual([1,2,3,4,5]);expect(trips[0].serviceNote).toContain("yapılmaz");
 });
});
describe("İDO tarihli resmî sefer kimliği",()=>{
 const source="https://api.ido.com.tr/idows/v2/ido/voyages?fromDate=2026-12-11&toDate=2026-12-11";
 const voyage={id:"TEST.20261211.1000",date:"2026-12-11",departureTime:"10:00",arrivalTime:"10:45",fromLocation:{name:"Pendik"},toLocation:{name:"Yalova"},status:"İptal Edildi",statusForWeb:"Normal"};
 it("iptal durumunu Normal etiketi silemez; farklı gün ve onaysız hat ayrılır",()=>{
  const parsed=parseIdoVoyages({voyages:[voyage,{...voyage,date:"2026-12-12"},{...voyage,toLocation:{name:"Esenköy"}}]},source,at,"2026-12-11");
  expect(parsed.trips).toHaveLength(1);expect(parsed.trips[0]).toMatchObject({serviceDate:"2026-12-11",operationalStatus:"CANCELLED",sourceVoyageId:voyage.id,priceSource:"unknown"});expect(parsed.review).toHaveLength(1);
 });
 it("aynı rota ve saatte başka kimlikli sefer iptal olmaz",()=>{
  const trips=parseIdoVoyages({voyages:[voyage]},source,at,"2026-12-11").trips;
  const matched=matchAnnouncementToTrips({id:"fixture",operator:"İDO",title:"İDO sefer iptali",body:"Pendik - Yalova 10:00 seferi iptal edilmiştir.",type:"CANCELLED_TRIPS",sourceVerified:true,sourceUrl:source,publishedAt:"11.12.2026",publishedAtSource:"SOURCE",checkedAt:at,sourceVoyageId:voyage.id},{nowMs:now,trips:[...trips,{...trips[0],id:"other",sourceVoyageId:"other-voyage"}]});
  expect(matched.map(m=>m.tripId)).toEqual([trips[0].id]);
 });
});
describe("yayın beslemesi ve değişiklik geçmişi",()=>{
 it("noktalı saat içeren çok tarihli duyuruyu yalnız ilgili gün, yön ve saate uygular",()=>{
  const source="https://www.turyol.com/Home/Tarifeler";
  const make=(id:string,origin:string,destination:string,departureTime:string,days=[5])=>makeVerifiedTrip({id,operator:"Turyol",origin,destination,departureTime,days,sourceUrl:source,checkedAt:at})!;
  const trips=[make("first","Eminönü","Esenköy","18:00"),make("leg","Eminönü","Çınarcık","18:00"),make("different-time","Kadıköy Metro","Esenköy","18:20"),make("other-day","Esenköy","Eminönü","16:05"),make("unrelated","Eminönü","Kadıköy","18:00"),make("weekend","Eminönü","Kocadere","18:00",[6])];
  const matched=matchAnnouncementToTrips({id:"fixture-multiday",operator:"Turyol",title:"İptal Seferler",body:"11.12.2026 18.00 Eminönü / Kadıköy - Çınarcık - Kocadere - Esenköy\n12.12.2026 16.05 Esenköy - Çınarcık - Eminönü\nSeferleri iptal edilmiştir.",type:"CANCELLED_TRIPS",sourceVerified:true,sourceUrl:source,publishedAt:"11.12.2026",publishedAtSource:"SOURCE",checkedAt:at},{nowMs:now,trips});
  expect(matched.map(m=>[m.tripId,m.confidence])).toEqual([["first","CONFIRMED"],["leg","CONFIRMED"]]);
 });
 it("başarılı kaynak kontrolü olmayan, sahte alan adlı ve gelecekte damgalanmış kaydı kabul etmez",()=>{
  expect(validateTariffFeed(feed(),now)?.trips).toHaveLength(1);
  const failed=feed();failed.checks[0].status="FAILED";expect(validateTariffFeed(failed,now)?.trips).toHaveLength(0);
  const forged=feed();forged.trips[0].sourceUrl="https://www.beyden.net.evil.test/tarife";expect(validateTariffFeed(forged,now)?.trips).toHaveLength(0);
  const mismatch=feed();mismatch.checks[0].contentHash="official-content";mismatch.trips[0].sourceContentHash="other-content";expect(validateTariffFeed(mismatch,now)?.trips).toHaveLength(0);
  expect(validateTariffFeed(feed(),now-1)).toBeNull();expect(validateTariffFeed(feed(),now+37*3600000)).toBeNull();
 });
 it("yalnız kontrol zamanı değişirse sefer değişikliği uydurmaz; gerçek saat farkını eski/yeni ile saklar",()=>{
  const old=feed(),next=structuredClone(old);next.trips[0].verifiedAt="2026-12-11T12:05:00Z";
  expect(diffTariffRecords(old,next)).toHaveLength(0);next.trips[0].departureTime="10:30";
  expect(diffTariffRecords(old,next)[0]).toMatchObject({before:{departureTime:"10:00"},after:{departureTime:"10:30"},sourceUrl:url});
 });
});

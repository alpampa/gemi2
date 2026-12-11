import { describe,it,expect } from "vitest";
import { classifyOperationalEffect } from "@/lib/utils/operational-effect";
import { hasAnnouncementEvidence,isVerificationFresh } from "@/lib/utils/announcement-evidence";
import { matchAnnouncementToTrips } from "@/lib/agents/announcement-trip-matcher";
import { reconcileOperationalEvents,eventStatusAt } from "@/lib/agents/operational-events";
import { discoverChannels } from "@/lib/agents/source-discovery";
import { buildAnnouncementsPayload } from "@/lib/agents/announcements-response";
import { announcementMatchesCategory } from "@/lib/utils/announcement-filter";
import { parseBudoAnnouncements,ANNOUNCEMENT_SOURCES } from "@/lib/agents/announcements-agent";
import type { OperatorAnnouncement } from "@/lib/types/announcement";
import type { RawOfficialTrip } from "@/lib/data/official-schedules";

const NOW=Date.parse("2026-12-11T09:00:00Z");
const stamp=new Date(NOW).toISOString();
const coverage=[{operator:"Dentur Avrasya",status:"SCANNED" as const,checkedAt:stamp}];
function ann(p:Partial<OperatorAnnouncement>={}):OperatorAnnouncement {
  return {id:"fixture",operator:"Dentur Avrasya",title:"Beşiktaş-Kadıköy sefer duyurusu",
    body:"11.12.2026 Beşiktaş-Kadıköy 10:00 seferi iptal edilmiştir.",type:"CANCELLED_TRIPS",
    publishedAt:"11.12.2026",publishedAtSource:"SOURCE",sourceVerified:true,
    sourceUrl:"https://www.denturavrasya.com/tr-TR/duyurular/fixture",checkedAt:stamp,...p};
}
/** Sentetik sefer, üretim verisi değildir. */
function trip(id:string,time:string,p:Partial<RawOfficialTrip>={}):RawOfficialTrip {
  return {id,operator:"Dentur Avrasya",origin:"Beşiktaş",destination:"Kadıköy",category:"BOGAZ",
    departureTime:time,platform:"",price:"",verifiedAt:stamp,
    sourceUrl:"https://www.denturavrasya.com/tr-TR/hatlarimiz/besiktaskadikoy",...p};
}
const trips=[trip("early","09:00"),trip("exact","10:00"),trip("later","11:00"),trip("reverse","10:00",{origin:"Kadıköy",destination:"Beşiktaş"})];
const match=(a:OperatorAnnouncement,items=trips) => matchAnnouncementToTrips(a,{nowMs:NOW,trips:items});
const reconcile=(announcements:OperatorAnnouncement[],previous:ReturnType<typeof reconcileOperationalEvents>=[],reports=coverage,nowMs=NOW) => reconcileOperationalEvents({previous,announcements,coverage:reports,nowMs});

describe("operasyonel anlam",() => {
  it.each([
    ["Adalar seferleri iptal edilmiştir.","ROUTE"],
    ["Beşiktaş Kadıköy 10:00 seferi yapılmayacaktır.","FULL_TRIP"],
    ["10:00 - 12:00 arasında seferler iptal edilmiştir.","TIME_RANGE"],
    ["Emirgan uğraması iptal edilmiştir.","STOP_SKIP"],
    ["Emirgan iskelesine uğranmayacaktır.","STOP_SKIP"],
    ["Güzergâh değiştirilmiştir.","ROUTE_CHANGE"],
    ["Seferler geçici olarak durdurulmuştur.","SERVICE_SUSPENSION"],
    ["İptal edilen seferler yeniden başlamıştır.","RESUMED_SERVICE"],
    ["Seferler kontrollü olarak devam etmektedir.","INFORMATION_ONLY"],
    ["İptal sefer bulunmamaktadır.","INFORMATION_ONLY"],
    ["Ek sefer konulmuştur.","ADDITIONAL_SERVICE"],
    ["Duyuru hakkında bilgi almak için arayın.","UNCERTAIN"],
  ])("%s → %s",(text,kind) => expect(classifyOperationalEffect(text)).toBe(kind));
});

describe("kaynak ve zaman kapıları",() => {
  it("resmî olmayan, tarihsiz ve SCAN_DAY kanıtı reddeder",() => {
    for(const p of [{sourceVerified:false},{sourceUrl:"https://denturavrasya.com.example.org/duyuru"},{publishedAt:undefined},{publishedAtSource:"SCAN_DAY" as const}]) expect(hasAnnouncementEvidence(ann(p))).toBe(false);
  });
  it("15 dakika sınırı, gelecek ve saat dilimi olmayan damga",() => {
    expect(isVerificationFresh(new Date(NOW-15*60_000).toISOString(),NOW)).toBe(true);
    expect(isVerificationFresh(new Date(NOW-15*60_000-1).toISOString(),NOW)).toBe(false);
    expect(isVerificationFresh(new Date(NOW+1).toISOString(),NOW)).toBe(false);
    expect(isVerificationFresh("2026-12-11T09:00:00",NOW)).toBe(false);
  });
  it("arşiv ve eksik kontrol damgası yayına çıkmaz",() => {
    for(const c of [{...coverage[0],usedFallback:true},{...coverage[0],checkedAt:undefined},{...coverage[0],checkedAt:new Date(NOW-16*60_000).toISOString()}]) {
      expect(buildAnnouncementsPayload({rawAnnouncements:[ann()],coverage:[c],health:[],todayTr:"11.12.2026",nowMs:NOW}).announcements).toEqual([]);
    }
  });
});

describe("kesin sefer kapsamı",() => {
  it("tek saati komşu saate ve ters yöne yaymaz",() => expect(match(ann()).filter(d=>d.confidence==="CONFIRMED").map(d=>d.tripId)).toEqual(["exact"]));
  it("karşılıklı ifadesi iki yönü kapsar",() => expect(match(ann({body:"Beşiktaş-Kadıköy karşılıklı 10:00 seferleri iptal edilmiştir."})).filter(d=>d.confidence==="CONFIRMED").map(d=>d.tripId)).toEqual(["exact","reverse"]));
  it("saat aralığını ve sınırlarını uygular",() => {
    const result=match(ann({body:"Beşiktaş-Kadıköy 10:00-11:00 arasında seferler iptal edilmiştir."}));
    expect(result.filter(d=>d.confidence==="CONFIRMED").map(d=>d.tripId)).toEqual(["exact","later"]);
  });
  it("gece yarısını aşan aralığı dar tutar",() => {
    const result=match(ann({body:"Beşiktaş-Kadıköy 23:00-01:00 arasında seferler iptal edilmiştir."}),[trip("night","23:30"),trip("after","00:30"),trip("day","12:00")]);
    expect(result.map(d=>d.tripId)).toEqual(["night","after"]);
  });
  it.each(["Emirgan uğraması iptal edilmiştir.","Beşiktaş-Kadıköy seferleri yeniden başlamıştır.","İptal sefer bulunmamaktadır.","Beşiktaş-Kadıköy seferleri kontrollü olarak devam etmektedir."])("kısmi/olumlu metin seferi iptal etmez: %s",body=>expect(match(ann({body}))).toEqual([]));
  it("bazı seferler ifadesi kesin değildir",() => expect(match(ann({body:"Beşiktaş-Kadıköy bazı seferler iptal edilmiştir."})).every(d=>d.confidence==="UNCERTAIN")).toBe(true));
  it("karantina, süresi dolmuş tarife ve eski duyuruyu reddeder",() => {
    expect(match(ann(),[trip("quarantine","10:00",{publicationStatus:"QUARANTINED"})])).toEqual([]);
    expect(match(ann(),[trip("old","10:00",{verifiedAt:"2026-12-01T09:00:00Z"})])).toEqual([]);
    expect(match(ann({publishedAt:"10.12.2026"}))).toEqual([]);
  });
});

describe("tekil olay, sürüm ve çelişki",() => {
  it("aynı metin farklı kanallarda tek olay ve iki kanıt olur",() => {
    const events=reconcile([ann(),ann({id:"popup",sourceUrl:"https://www.denturavrasya.com/"})]);
    expect(events).toHaveLength(1);expect(events[0].evidence).toHaveLength(2);
  });
  it("metin güncellendiğinde kimlik ve önceki sürüm korunur",() => {
    const old=reconcile([ann()]);const next=reconcile([ann({body:"Beşiktaş-Kadıköy 11:00 seferi iptal edilmiştir."})],old);
    expect(next[0].id).toBe(old[0].id);expect(next[0].versions).toHaveLength(2);
    expect(next[0].versions[0].body).toContain("10:00");
  });
  it("kaldırılma yeniden başlama değildir",() => {
    const events=reconcile([],reconcile([ann()]));
    expect(events[0].status).toBe("PENDING_VERIFICATION");expect(events[0].reviewReasons.join()).toContain("kanıtlamaz");
  });
  it("erişim kesintisi ve süre dolumu ayrıdır",() => {
    const old=reconcile([ann()]);
    expect(reconcileOperationalEvents({previous:old,announcements:[],coverage:[{operator:"Dentur Avrasya",status:"FAILED"}],nowMs:NOW})[0].status).toBe("SOURCE_UNAVAILABLE");
    expect(eventStatusAt(old[0],NOW+16*60_000)).toBe("STALE_DATA");
  });
  it("iptal ve yeniden başlama aynı kapsamdaysa kesin yayın yapılmaz",() => {
    const resumed=ann({id:"resume",type:"RESUMED_SERVICE",body:"11.12.2026 Beşiktaş-Kadıköy 10:00 seferi yeniden başlamıştır."});
    const events=reconcile([ann(),resumed]);expect(events.every(e=>e.status==="CONFLICTING_EVIDENCE")).toBe(true);
    const payload=buildAnnouncementsPayload({rawAnnouncements:[ann(),resumed],coverage,health:[],todayTr:"11.12.2026",nowMs:NOW});
    expect(payload.announcements).toEqual([]);expect(payload.disruptions).toEqual([]);
  });
  it("aynı kaynak kimliğinin iki içeriği çelişki oluşturur",() => {
    expect(reconcile([ann(),ann({body:"Beşiktaş-Kadıköy 11:00 seferi iptal edilmiştir."})])[0].status).toBe("CONFLICTING_EVIDENCE");
  });
});

describe("kategori ve kanal keşfi",() => {
  it("Dentur duyuruları firma adına göre tek kategoriye sabitlenmez",() => {
    expect(announcementMatchesCategory(ann({body:"Yalova-Büyükada seferi iptal."}),"DIS_HATLAR")).toBe(true);
    expect(announcementMatchesCategory(ann({title:"Adalar",body:"Adalar seferleri iptal."}),"BOGAZ")).toBe(false);
    expect(announcementMatchesCategory(ann({body:"Beşiktaş-Kadıköy seferi iptal."}),"IC_HATLAR")).toBe(true);
  });
  it("belirsiz hat yalnız tüm hatlarda kalır",() => {
    const a=ann({title:"Duyuru",body:"Bazı seferler iptal edilmiştir."});
    expect(announcementMatchesCategory(a,"ALL")).toBe(true);
    expect(announcementMatchesCategory(a,"ADALAR")).toBe(false);
  });
  it("popup/görsel/PDF/JS/sosyal kanalları aday olarak bulur, metni yayımlamaz",() => {
    const html='<div class="modal">Sefer iptali<img src="/notice.png"></div><a href="/notice.pdf">Duyuru</a><a href="https://facebook.com/operator">Haberler</a><script src="/popup.js"></script><a href="https://evil.example/notice.pdf">sahte</a>';
    const channels=discoverChannels("Dentur Avrasya",html,"https://www.denturavrasya.com/");
    expect(channels.map(c=>c.kind)).toEqual(expect.arrayContaining(["POPUP","IMAGE","PDF","SOCIAL","JAVASCRIPT"]));
    expect(channels.some(c=>c.url.includes("evil.example"))).toBe(false);
    expect(channels.every(c=>c.status!=="ACTIVE_VERIFIED" as string)).toBe(true);
  });
  it("BUDO boş sayfa imzasını ayırır, görselde iptal yok demez",() => {
    const channel=ANNOUNCEMENT_SOURCES.find(s=>s.operator==="BUDO")!.channels[0];
    const empty='<div class="headerTitle">İptal Seferler</div><div class="specialOffer"><div class="lostItem">İptal Sefer Bulunamadı</div></div>';
    expect(channel.validate!(empty)).toBe(true);expect(channel.emptyReason!(empty,NOW)).toBeUndefined();
    const image=empty.replace("İptal Sefer Bulunamadı",'<img src="/iptal.png">');
    expect(channel.emptyReason!(image,NOW)).toContain("incelemesi");expect(parseBudoAnnouncements(image)).toEqual([]);
  });
});

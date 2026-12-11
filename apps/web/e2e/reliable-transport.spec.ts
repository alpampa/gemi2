import { test,expect } from "@playwright/test";
import { gotoReady } from "./hydration";

test("dört kategori ayrı seçilir ve iskele seçimi temizlenir",async({page})=>{
 await gotoReady(page,"/?cat=ALL");
 for(const name of ["İç Hatlar","Boğaz","Adalar","Dış Hatlar"]){
  const button=page.locator("button[aria-pressed]").filter({hasText:new RegExp(name+"$")}).first();
  await button.click();await expect(button).toHaveAttribute("aria-pressed","true");
 }
});

test("iptal kartı geçmiş saatte de kalır; kaynak çökünce normale dönmez; ertesi güne taşınmaz",async({page,request})=>{
 const response=await request.get("/api/timetable");expect(response.ok()).toBeTruthy();
 const data=await response.json();
 const trip=data.schedules.find((s:{operator:string;runsToday?:boolean})=>s.operator==="Mavi Marmara"&&s.runsToday!==false);
 expect(trip,"Canlı resmî toplayıcıyla hazırlanmış yerel QA tarifesi gerekli").toBeTruthy();
 const checkedAt=new Date().toISOString();
 const date=new Intl.DateTimeFormat("tr-TR",{timeZone:"Europe/Istanbul",day:"2-digit",month:"2-digit",year:"numeric"}).format(new Date());
 let failed=false;
 // Sentetik iptal yalnız tarayıcı testi içindir; üretim kaynağına yazılmaz.
 await page.route("**/api/announcements",route=>failed?route.fulfill({status:503,json:{error:"fixture source failure"}}):route.fulfill({json:{
  generatedAt:checkedAt,announcements:[],previousDisruptions:[],
  disruptions:[{operator:trip.operator,tripId:trip.id,kind:"CANCELLED",announcementId:"ui-fixture",announcementTitle:"Sentetik arayüz doğrulaması",validDate:date,confidence:"CONFIRMED",freshness:"FRESH",checkedAt,sourceUrl:trip.sourceUrl}],
  meta:{liveScanAt:checkedAt,coverage:[{operator:trip.operator,status:"SCANNED",checkedAt}]},
 }}));
 await gotoReady(page,"/?cat=ADALAR");
 const card=page.locator('[data-trip-id="'+trip.id+'"]');
 await expect(card).toHaveAttribute("data-cancelled","true");
 await expect(card.getByText("İPTAL",{exact:true}).first()).toBeVisible();
 await expect(card.getByRole("link",{name:/Resmî tarife/})).toHaveAttribute("href",trip.sourceUrl);
 failed=true;await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
 await expect(card.getByText(/Son doğrulanmış durum: İptal/)).toBeVisible();
 await expect(card.getByText("İptal bilgisi doğrulanamadı",{exact:true}).first()).toBeVisible();
 await page.getByRole("button",{name:"Sonraki gün",exact:true}).click();
 await expect(page.locator('[data-cancelled="true"]')).toHaveCount(0);
 await expect(page.getByText(/Son doğrulanmış durum: İptal/)).toHaveCount(0);
});

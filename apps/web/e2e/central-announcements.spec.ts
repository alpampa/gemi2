import {test,expect} from "@playwright/test";
import {gotoReady} from "./hydration";

function payload() {
  const checkedAt=new Date().toISOString();
  const today=new Intl.DateTimeFormat("tr-TR",{timeZone:"Europe/Istanbul",day:"2-digit",month:"2-digit",year:"numeric"}).format(new Date());
  const base={type:"CANCELLED_TRIPS",publishedAt:today,publishedAtSource:"SOURCE",sourceVerified:true,checkedAt};
  return {announcements:[
    {...base,id:"fixture-island",operator:"Dentur Avrasya",title:"Adalar sefer iptali",body:"Adalar seferlerimiz iptal edilmiştir.",sourceUrl:"https://www.denturavrasya.com/tr-TR/duyurular"},
    {...base,id:"fixture-bogaz",operator:"Turyol",title:"Boğaz sefer iptali",body:"Üsküdar-Beşiktaş seferleri iptal edilmiştir.",sourceUrl:"https://turyol.com/Home/AktifPopupDuyurulari"},
    {...base,id:"fixture-external",operator:"BUDO",title:"Mudanya-Kabataş sefer iptali",body:"Mudanya-Kabataş seferleri iptal edilmiştir.",sourceUrl:"https://budo.burulas.com.tr/tr/Budo/CancelledVoyages"},
  ],disruptions:[],meta:{coverage:["Dentur Avrasya","Turyol","BUDO"].map(operator=>({operator,status:"SCANNED",checkedAt}))}};
}

test("kategori kapsamı, tüm hatlar ve açık tercih kalıcılığı",async({page}) => {
  // Sentetik API yanıtı yalnız arayüz testi içindir; gerçek iptal iddiası değildir.
  await page.route("**/api/announcements",route=>route.fulfill({json:payload()}));
  await gotoReady(page,"/?cat=ADALAR");
  const board=page.locator('section[aria-labelledby="cancelled-trips-heading"]');
  await expect(board.getByText("Dentur",{exact:true})).toBeVisible();
  await expect(board.getByText("BUDO",{exact:true})).toHaveCount(0);
  await page.getByLabel("Duyuru kapsamı",{exact:true}).selectOption("ALL");
  await expect(board.getByText("BUDO",{exact:true})).toBeVisible();
  await expect(board.getByText("Turyol",{exact:true})).toBeVisible();
  await expect(board.getByText(/Son doğrulama/).first()).toBeVisible();
  await page.reload({waitUntil:"domcontentloaded"});
  await expect(page.getByLabel("Duyuru kapsamı",{exact:true})).toHaveValue("ALL");
  await page.getByRole("button",{name:"Tercihi sıfırla",exact:true}).click();
  await expect(page.getByLabel("Duyuru kapsamı",{exact:true})).toHaveValue("CURRENT");
});

test("API kesilince önceki iptal kesin bilgi olarak ekranda kalmaz",async({page}) => {
  let fail=false;
  await page.route("**/api/announcements",route=>fail ? route.fulfill({status:503,json:{error:"Fixture source unavailable"}}) : route.fulfill({json:payload()}));
  await gotoReady(page,"/?cat=ADALAR");
  const board=page.locator('section[aria-labelledby="cancelled-trips-heading"]');
  await expect(board.getByText(/Adalar seferlerimiz iptal/).first()).toBeVisible();
  fail=true;
  await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
  await expect(board.getByText("İptal bilgisi doğrulanamadı",{exact:false}).first()).toBeVisible();
  await expect(board.getByText(/Adalar seferlerimiz iptal/)).toHaveCount(0);
});

test("kaynak yönetimi anahtarsız okunamaz veya çalıştırılamaz",async({request}) => {
  expect((await request.get("/api/admin/source-monitor")).status()).toBe(401);
  expect((await request.post("/api/admin/source-monitor")).status()).toBe(401);
});

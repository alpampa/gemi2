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


test("yönetici kaynak paneli kanıtı, eski/yeni sürümü ve geciken turu gösterir",async({page},testInfo)=>{
  const at=new Date().toISOString();
  // Bu senaryoda yalnız panel görünümü mock edilir. Gerçek anahtarsız
  // endpoint reddi üstteki ayrı testte sunucuda doğrulanır.
  await page.addInitScript(()=>sessionStorage.setItem("vapur_admin_key","ui-fixture-only"));
  await page.route("**/api/telemetry/stats",route=>route.fulfill({contentType:"application/json",body:"null"}));
  await page.route("**/api/audit",route=>route.fulfill({status:401,json:{error:"fixture"}}));
  await page.route("**/api/ads",route=>route.fulfill({status:401,json:{error:"fixture"}}));
  await page.route("**/api/admin/source-monitor",route=>route.fulfill({json:{
    storage:"memory",health:[],recentChanges:[],lastTick:null,
    discovery:{checks:[],history:[]},
    heartbeat:{lastTickAt:null,overdue:true,persistent:false,note:"Sentetik panel doğrulaması."},
    inventory:[{operator:"Dentur Avrasya",website:"https://www.denturavrasya.com",timetableSources:[],pollMinutes:5,discoveryMinutes:30,unsupported:[],channels:[{label:"Resmî duyurular",url:"https://www.denturavrasya.com/tr-TR/duyurular",method:"GET"}]}],
    events:[{id:"ui-event",operator:"Dentur Avrasya",status:"PENDING_VERIFICATION",effect:"STOP_SKIP",categories:["BOGAZ"],firstSeenAt:at,lastVerifiedAt:at,times:[],piers:[],canonicalContent:"fixture",
      reviewReasons:["Sentetik kapsam incelemesi gerekiyor."],evidence:[{announcementId:"fixture",url:"https://www.denturavrasya.com/tr-TR/duyurular",checkedAt:at,contentHash:"fixture"}],
      versions:[{at,title:"Sentetik inceleme kaydı",body:"Önceki kaynak metni",effect:"STOP_SKIP",contentHash:"old"},{at,title:"Sentetik inceleme kaydı",body:"Yeni kaynak metni",effect:"STOP_SKIP",contentHash:"new"}],
    }],
  }}));
  await gotoReady(page,"/admin");
  await page.getByRole("button",{name:"Kaynak ve iptal izleme",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Merkezî kaynak ve iptal izleme"})).toBeVisible();
  await expect(page.getByText(/Arka plan turu gecikti/)).toBeVisible();
  await page.locator("summary").filter({hasText:"Sentetik inceleme kaydı"}).click();
  await expect(page.getByText("Önceki kaynak metni",{exact:true})).toBeVisible();
  await expect(page.getByText("Yeni kaynak metni",{exact:true})).toBeVisible();
  await expect(page.getByRole("link",{name:"Resmî kanıt",exact:true})).toHaveAttribute("href","https://www.denturavrasya.com/tr-TR/duyurular");
  await page.screenshot({path:testInfo.outputPath("source-monitor.png"),fullPage:true});
});

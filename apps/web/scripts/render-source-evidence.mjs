/** Temiz tarayıcı oturumundan DOM kanıtı. CAPTCHA/oturum engeli aşılmaz. */
import { chromium } from "@playwright/test";
export async function renderSourceEvidence(inventory,discoverChannels) {
  const browser=await chromium.launch({headless:true});
  const reports=[];
  try {
    let index=0;
    const worker=async () => {
      while(index<inventory.length) {
        const operator=inventory[index++];
        const context=await browser.newContext({locale:"tr-TR",serviceWorkers:"block"});
        const page=await context.newPage();
        const checkedAt=new Date().toISOString();
        try {
          const response=await page.goto(operator.website,{waitUntil:"domcontentloaded",timeout:12_000});
          if (!response?.ok()) throw new Error("HTTP "+response?.status());
          await page.waitForLoadState("networkidle",{timeout:4_000}).catch(()=>{});
          const html=await page.content();
          if (/just a moment|captcha|attention required|access denied/i.test(html)) throw new Error("Erişim doğrulaması gerekiyor; inceleme durduruldu.");
          reports.push({operator:operator.operator,url:page.url(),checkedAt,status:"PENDING_VERIFICATION",method:"fresh-browser-context",channels:discoverChannels(operator.operator,html,operator.website)});
        } catch(e) {
          reports.push({operator:operator.operator,url:operator.website,checkedAt,status:"SOURCE_UNAVAILABLE",error:e instanceof Error ? e.message : "Tarayıcı kanıtı alınamadı."});
        } finally { await context.close(); }
      }
    };
    await Promise.all([worker(),worker()]);
  } finally { await browser.close(); }
  return reports;
}

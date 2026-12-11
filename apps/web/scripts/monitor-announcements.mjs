/** Bağımsız 5 dakikalık tetikleyici. --once tek tur; varsayılan süreç kapanana kadar sürer.
 * GEMI2_MONITOR_URL ve CRON_SECRET ortamdan gelir. Sırlar loglanmaz. */
const endpoint=new URL(process.env.GEMI2_MONITOR_URL || "https://gemi2-one.vercel.app/api/cron/monitor");
if (endpoint.pathname!=="/api/cron/monitor" || endpoint.username || endpoint.password || (endpoint.protocol!=="https:" && !(endpoint.protocol==="http:" && endpoint.hostname==="localhost"))) throw new Error("Geçersiz izleme uç noktası.");
const secret=process.env.CRON_SECRET;
if (!secret) throw new Error("CRON_SECRET tanımlı değil. Zamanlama başlatılmadı.");
let failures=0;
async function tick() {
  try {
    const response=await fetch(endpoint,{headers:{authorization:"Bearer "+secret},redirect:"error",signal:AbortSignal.timeout(65_000)});
    if (!response.ok) throw new Error("HTTP "+response.status);
    const data=await response.json();
    if (data.skipped!=="locked" && typeof data.checksAttempted!=="number") throw new Error("Beklenen tur yanıtı alınamadı.");
    failures=0;
    console.log(JSON.stringify({at:new Date().toISOString(),ok:true,checksAttempted:data.checksAttempted,checksSucceeded:data.checksSucceeded,persisted:data.persisted,skipped:data.skipped}));
  } catch(e) {
    failures++;
    console.error(JSON.stringify({at:new Date().toISOString(),ok:false,consecutiveFailures:failures,error:e instanceof Error ? e.message : "Kontrol başarısız"}));
    if (process.argv.includes("--once")) process.exitCode=1;
  }
}
await tick();
if (!process.argv.includes("--once")) {
  const loop=async () => { await tick(); setTimeout(loop,Math.min(5*60_000*2**Math.min(failures,2),20*60_000)); };
  setTimeout(loop,5*60_000);
}

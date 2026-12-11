/** Resmî kaynakları salt okunur kontrol eder. Üretim tarife/snapshot dosyalarına yazmaz. */
import { createServer } from "vite";
import { writeFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
const web=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const server=await createServer({configFile:false,root:web,resolve:{alias:{"@":path.join(web,"src")}},server:{middlewareMode:true},appType:"custom"});
try {
  const {runMonitorTick,getMonitorState}=await server.ssrLoadModule("/src/lib/agents/announcement-monitor.ts");
  const {runSourceDiscovery,getSourceInventory,discoverChannels}=await server.ssrLoadModule("/src/lib/agents/source-discovery.ts");
  const tick=await runMonitorTick({trigger:"manual"});
  const discovery=await runSourceDiscovery();
  const monitor=await getMonitorState();
  const rendered=process.argv.includes("--render") ? await (await import("./render-source-evidence.mjs")).renderSourceEvidence(getSourceInventory(),discoverChannels) : undefined;
  const result={rendered,checkedAt:new Date().toISOString(),tick,inventory:getSourceInventory(),discovery,health:monitor.health,events:monitor.events};
  const out=path.resolve(web,"../../docs/evidence/announcement-sources-"+result.checkedAt.slice(0,10)+".json");
  await mkdir(path.dirname(out),{recursive:true});await writeFile(out,JSON.stringify(result,null,2)+"\n");
  console.log(JSON.stringify({report:out,checksAttempted:tick.checksAttempted,checksSucceeded:tick.checksSucceeded,checksFailed:tick.checksFailed,noSource:tick.noSource,discoveredChannels:discovery.checks.reduce((n,c)=>n+c.channels.length,0)},null,2));
} finally { await server.close(); }

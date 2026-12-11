import { NextResponse } from "next/server";
import { MONITOR_INTERVAL_MS, getMonitorState } from "@/lib/agents/announcement-monitor";
import { isKvConfigured } from "@/lib/agents/kv-store";
import { readRuntimeMonitor } from "@/lib/agents/runtime-feed";
import { isVerificationFresh } from "@/lib/utils/announcement-evidence";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * KAYNAK SAĞLIĞI VE DEĞİŞİKLİK GEÇMİŞİ (herkese açık, veri üretmez)
 *
 * Kullanıcıya/operasyona "hangi firmanın kaynağı şu an doğrulanabiliyor?"
 * sorusunun dürüst yanıtını verir. Tarama tetiklemez; yalnızca son turun
 * kalıcı sonucunu okur.
 */
export async function GET() {
  const runtime=await readRuntimeMonitor(Date.now(),7*86400000);
  if(runtime){const age=Date.now()-Date.parse(runtime.generatedAt);return NextResponse.json({generatedAt:new Date().toISOString(),
    intervalMs:300000,persistent:true,storage:"versioned-git",lastTickAt:runtime.generatedAt,heartbeatOverdue:age>10*60000,
    operators:(runtime.health??[]).map(h=>h.status==="OK"&&!isVerificationFresh(h.lastCheckedAt)?{...h,status:"DEGRADED",note:"Kaynak kontrolü güncelliğini kaybetti."}:h),
    recentChanges:(runtime.history??[]).slice(0,50),lastTick:{triggeredAt:runtime.generatedAt,
      checksAttempted:(runtime.coverage??[]).filter(c=>c.status!=="NO_SOURCE").length,
      checksSucceeded:(runtime.coverage??[]).filter(c=>c.status==="SCANNED").length,
      checksFailed:(runtime.coverage??[]).filter(c=>c.status==="FAILED").length}});}
  const state = await getMonitorState();
  return NextResponse.json({
    generatedAt: new Date().toISOString(),
    intervalMs: MONITOR_INTERVAL_MS,
    persistent: isKvConfigured(),
    storage: state.storage,
    operators: state.health,
    recentChanges: state.recentChanges.slice(0, 50),
    lastTick: state.lastTick,
  });
}

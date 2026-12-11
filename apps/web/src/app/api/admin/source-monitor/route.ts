import { NextRequest, NextResponse } from "next/server";
import { verifyAdminAuth } from "@/lib/utils/admin-auth";
import { getMonitorState, runMonitorTick } from "@/lib/agents/announcement-monitor";
import { getSourceDiscovery, getSourceInventory, runSourceDiscovery } from "@/lib/agents/source-discovery";
import { kvDel, kvSetNx } from "@/lib/agents/kv-store";
import { readRuntimeMonitor, readRuntimeTariffs, readRuntimeFile } from "@/lib/agents/runtime-feed";
import catalog from "@/lib/data/verified-source-catalog.json";
import { eventStatusAt } from "@/lib/agents/operational-events";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request:NextRequest) {
  if (!verifyAdminAuth(request)) return NextResponse.json({ error:"Unauthorized" },{ status:401 });
  const [monitor,discovery,runtime,tariffs,weekly] = await Promise.all([getMonitorState(),getSourceDiscovery(),readRuntimeMonitor(Date.now(),7*86400000),readRuntimeTariffs(),readRuntimeFile("discovery.json")]);
  if (runtime) {
    return NextResponse.json({storage:"versioned-git",health:runtime.health??[],recentChanges:runtime.history??[],
      events:(runtime.events??[]).map(e=>({...e,status:eventStatusAt(e,Date.now())})),lastTick:null,
      inventory:getSourceInventory(),discovery,tariffs,catalog,weekly,
      heartbeat:{lastTickAt:runtime.generatedAt,overdue:Date.now()-Date.parse(runtime.generatedAt)>10*60000,persistent:true,
        note:"Hedef 5 dk. GitHub planlayıcısı gecikebilir; tam geçmiş sürümlü veri dalında korunur. Yeni adaylar yönetici incelemesi olmadan yayımlanmaz."}});
  }
  const lastTick = Date.parse(monitor.lastTick?.triggeredAt ?? "");
  return NextResponse.json({ ...monitor,archives:undefined,inventory:getSourceInventory(),discovery,tariffs,catalog,weekly,
    heartbeat:{ lastTickAt:monitor.lastTick?.triggeredAt ?? null,
      overdue:!Number.isFinite(lastTick) || Date.now()-lastTick>15*60_000,
      persistent:monitor.storage === "upstash",
      note:"5 dakikalık hedef için haricî tetikleyici gerekir. Tarayıcı sorgulaması arka plan görevinin çalıştığını kanıtlamaz." } });
}

export async function POST(request:NextRequest) {
  if (!verifyAdminAuth(request)) return NextResponse.json({ error:"Unauthorized" },{ status:401 });
  // Serbest URL veya yolcu verisi kabul edilmez. Mevcut onaylı kaynaklar yeniden okunur.
  const key="vapur:monitor:lock";
  if (!await kvSetNx(key,String(Date.now()),70)) return NextResponse.json({ skipped:"locked" },{ status:409 });
  try {
    const tick=await runMonitorTick({trigger:"manual"});
    await runSourceDiscovery();
    return NextResponse.json(tick,{ status:tick.checksAttempted>0 && !tick.checksSucceeded ? 502 : 200 });
  } finally { await kvDel(key); }
}

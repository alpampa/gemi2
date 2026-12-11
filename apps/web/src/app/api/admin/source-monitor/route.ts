import { NextRequest, NextResponse } from "next/server";
import { verifyAdminAuth } from "@/lib/utils/admin-auth";
import { getMonitorState, runMonitorTick } from "@/lib/agents/announcement-monitor";
import { getSourceDiscovery, getSourceInventory, runSourceDiscovery } from "@/lib/agents/source-discovery";
import { kvDel, kvSetNx } from "@/lib/agents/kv-store";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request:NextRequest) {
  if (!verifyAdminAuth(request)) return NextResponse.json({ error:"Unauthorized" },{ status:401 });
  const [monitor,discovery] = await Promise.all([getMonitorState(),getSourceDiscovery()]);
  const lastTick = Date.parse(monitor.lastTick?.triggeredAt ?? "");
  return NextResponse.json({ ...monitor,archives:undefined,inventory:getSourceInventory(),discovery,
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

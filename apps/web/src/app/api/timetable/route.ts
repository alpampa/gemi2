import { NextResponse } from "next/server";
import { getLiveOrOfficialSchedules } from "@/lib/agents/timetable-engine";
export const dynamic="force-dynamic";
export const revalidate=0;
export async function GET(){
  try{return NextResponse.json(await getLiveOrOfficialSchedules());}
  catch{return NextResponse.json({error:"Sefer bilgisi doğrulanamadı"},{status:503});}
}

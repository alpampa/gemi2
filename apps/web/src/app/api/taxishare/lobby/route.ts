import { NextRequest, NextResponse } from "next/server";
import {
  getPublicLobby,
  joinLobby,
  leaveLobby,
  addLobbyMessage
} from "@/lib/services/taxi-lobby-service";
import { checkIpRateLimit, rateLimitExceededResponse } from "@/lib/utils/rate-limit";

export const dynamic = "force-dynamic";
const LOBBY_POST_RATE_LIMIT = 30;
const LOBBY_POST_WINDOW_SECONDS = 60;

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const origin = (searchParams.get("origin") || "Bostancı").slice(0, 60);
    const destination = (searchParams.get("destination") || "Büyükada").slice(0, 60);
    const participantId = searchParams.get("participantId")?.slice(0, 60) || undefined;

    const lobby = getPublicLobby(origin, destination, participantId);

    return NextResponse.json(lobby, {
      headers: { "Cache-Control": "no-store, max-age=0" }
    });
  } catch (error) {
    console.error("Taxi share lobby GET error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const contentLength = Number(req.headers.get("content-length") || 0);
    if (contentLength > 4096) {
      return NextResponse.json({ error: "Payload too large" }, { status: 413 });
    }

    const rawText = await req.text();
    if (rawText.length > 4096) {
      return NextResponse.json({ error: "Payload too large" }, { status: 413 });
    }

    let body: Record<string, unknown>;
    try {
      body = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
    }

    const rate = await checkIpRateLimit(req, {
      prefix: "taxishare",
      limit: LOBBY_POST_RATE_LIMIT,
      windowSeconds: LOBBY_POST_WINDOW_SECONDS,
    });
    if (!rate.allowed) {
      return rateLimitExceededResponse(rate.retryAfterSeconds);
    }

    const { action, origin, destination, payload } = body;

    if (!origin || !destination || typeof origin !== "string" || typeof destination !== "string") {
      return NextResponse.json({ error: "Missing or invalid origin or destination" }, { status: 400 });
    }
    const safeOrigin = origin.trim().slice(0, 60);
    const safeDestination = destination.trim().slice(0, 60);
    const safePayload = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : null;

    if (action === "JOIN") {
      if (!safePayload) {
        return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
      }

      const name = String(safePayload.name || "").trim().slice(0, 40) || "Misafir Yolcu";
      const phone = String(safePayload.phone || "").trim().slice(0, 20);
      const note = safePayload.note ? String(safePayload.note).trim().slice(0, 150) : "";
      const rawCount = Number(safePayload.passengerCount) || 1;
      const passengerCount = Math.max(1, Math.min(6, rawCount));

      const result = joinLobby(safeOrigin, safeDestination, {
        name,
        phone,
        passengerCount,
        note
      });
      return NextResponse.json(result);
    }

    if (action === "LEAVE") {
      if (!safePayload?.participantId || typeof safePayload.participantId !== "string") {
        return NextResponse.json({ error: "Missing participantId" }, { status: 400 });
      }
      const lobby = leaveLobby(safeOrigin, safeDestination, safePayload.participantId.slice(0, 60));
      return NextResponse.json({ lobby, success: true });
    }

    if (action === "MESSAGE") {
      if (!safePayload) {
        return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
      }

      const senderId = String(safePayload.senderId || "anon").slice(0, 60);
      const senderName = String(safePayload.senderName || "Misafir").trim().slice(0, 40);
      const text = String(safePayload.text || "").trim().slice(0, 300);

      if (!text) {
        return NextResponse.json({ error: "Message text cannot be empty" }, { status: 400 });
      }

      const lobby = addLobbyMessage(safeOrigin, safeDestination, senderId, senderName, text);
      return NextResponse.json({ lobby, success: true });
    }

    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  } catch (error) {
    console.error("Taxi share lobby POST error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

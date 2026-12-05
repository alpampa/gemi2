import { NextRequest, NextResponse } from "next/server";
import { recordTelemetryEvent } from "@/lib/services/passenger-analytics-service";
import { parseTelemetryPayload } from "@/lib/utils/telemetry-validation";
import { checkIpRateLimit, rateLimitExceededResponse } from "@/lib/utils/rate-limit";

export const dynamic = "force-dynamic";
const RATE_LIMIT = 90;
const RATE_WINDOW_SECONDS = 60;

export async function POST(req: NextRequest) {
  try {
    const contentLength = Number(req.headers.get("content-length") || 0);
    if (contentLength > 8192) {
      return NextResponse.json({ error: "Payload too large" }, { status: 413 });
    }

    const bodyText = await req.text();
    if (bodyText.length > 8192) {
      return NextResponse.json({ error: "Payload too large" }, { status: 413 });
    }

    let input: unknown;
    try {
      input = JSON.parse(bodyText);
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON payload" },
        { status: 400 },
      );
    }
    const body = parseTelemetryPayload(input);
    if (!body) {
      return NextResponse.json(
        { error: "Invalid event payload" },
        { status: 400 },
      );
    }

    const rate = await checkIpRateLimit(req, {
      prefix: "telemetry",
      limit: RATE_LIMIT,
      windowSeconds: RATE_WINDOW_SECONDS,
      fallbackSeed: body.sessionId,
    });
    if (!rate.allowed) {
      return rateLimitExceededResponse(rate.retryAfterSeconds);
    }

    const summary = await recordTelemetryEvent(body);

    return NextResponse.json(
      {
        success: true,
        eventType: body.eventType,
        totalConfirmedOnboard: summary.totalConfirmedOnboard,
        totalGpsUnderway: summary.totalGpsUnderway,
      },
      {
        headers: {
          "Cache-Control": "no-store, max-age=0",
        },
      },
    );
  } catch (error) {
    console.error("Telemetry event record error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

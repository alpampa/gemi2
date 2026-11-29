import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  ANNOUNCEMENT_SOURCES,
  scrapeAllAnnouncements,
  type OperatorScanReport,
} from "@/lib/agents/announcements-agent";
import { getLiveScan, __resetLiveScanCache } from "@/lib/agents/live-scan-cache";

vi.mock("@/lib/agents/announcements-agent", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/agents/announcements-agent")>();
  return { ...actual, scrapeAllAnnouncements: vi.fn() };
});

/**
 * REGRESYON: İstemci dakikada bir /api/announcements'ı yokluyor. Kalıcı olarak
 * 403 dönen resmî kaynak her turda yedek proxy'lerle birlikte yeniden
 * denendiğinde istek 10-16 sn sürüyor ve site gereksiz yoruluyordu. Başarısız
 * kaynak artık 5 dk atlanır — ama listeden DÜŞMEZ, "doğrulanamadı" kalır.
 */

const OPERATORS = ANNOUNCEMENT_SOURCES.map((s) => s.operator);
const FAILING = OPERATORS[0];

const mockedScan = vi.mocked(scrapeAllAnnouncements);

function buildResult(operators: string[]) {
  const coverage: OperatorScanReport[] = [];
  const snapshots: { operator: string; announcements: never[] }[] = [];
  const failures: { operator: string; error: string }[] = [];
  for (const op of operators) {
    const url = `https://example.test/${encodeURIComponent(op)}`;
    if (op === FAILING) {
      const error = `Kaynak alınamadı — direct: HTTP 403: ${url}`;
      coverage.push({ operator: op, status: "FAILED", url, error });
      failures.push({ operator: op, error });
    } else {
      coverage.push({ operator: op, status: "SCANNED", url, announcementCount: 0 });
      snapshots.push({ operator: op, announcements: [] });
    }
  }
  return { snapshots, failures, coverage };
}

let nowMs = 1_000_000;

beforeEach(() => {
  __resetLiveScanCache();
  nowMs = 1_000_000;
  vi.spyOn(Date, "now").mockImplementation(() => nowMs);
  mockedScan.mockReset();
  mockedScan.mockImplementation(async (options) =>
    buildResult(options?.operators ?? OPERATORS)
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("getLiveScan — başarısız kaynak backoff'u", () => {
  it("ilk turda tüm kaynaklar taranır; başarısız kaynak raporda kalır", async () => {
    const scan = await getLiveScan();
    expect(mockedScan).toHaveBeenCalledTimes(1);
    expect(mockedScan.mock.calls[0][0]?.operators).toEqual(OPERATORS);

    const failed = scan?.coverage.find((c) => c.operator === FAILING);
    expect(failed?.status).toBe("FAILED");
    expect(failed?.checkedAt).toBe(new Date(nowMs).toISOString());
  });

  it("TTL sonrası başarısız kaynak ATLANIR ama FAILED olarak raporlanır (gizlenmez)", async () => {
    await getLiveScan();
    nowMs += 61_000; // TTL geçti, backoff (5 dk) sürüyor
    const second = await getLiveScan();

    expect(mockedScan).toHaveBeenCalledTimes(2);
    expect(mockedScan.mock.calls[1][0]?.operators).not.toContain(FAILING);
    expect(mockedScan.mock.calls[1][0]?.operators).toContain(OPERATORS[1]);

    const failed = second?.coverage.find((c) => c.operator === FAILING);
    expect(failed?.status).toBe("FAILED");
    expect(failed?.error).toContain("403");
    // "Son kontrol" damgası ileri taşınmaz: gerçek son deneme anı korunur.
    expect(failed?.checkedAt).toBe(new Date(1_000_000).toISOString());
    expect(second?.failures.some((f) => f.operator === FAILING)).toBe(true);
  });

  it("5 dakika dolunca kaynak yeniden denenir", async () => {
    await getLiveScan();
    nowMs += 5 * 60 * 1000 + 1;
    await getLiveScan();
    expect(mockedScan.mock.calls[1][0]?.operators).toContain(FAILING);
  });

  it("force (cron) backoff'u atlar", async () => {
    await getLiveScan();
    nowMs += 61_000;
    await getLiveScan({ force: true });
    expect(mockedScan.mock.calls[1][0]?.operators).toContain(FAILING);
  });

  it("kaynak düzelirse backoff temizlenir", async () => {
    await getLiveScan();
    nowMs += 5 * 60 * 1000 + 1;
    mockedScan.mockImplementationOnce(async (options) => {
      const result = buildResult(options?.operators ?? OPERATORS);
      return {
        snapshots: result.snapshots,
        failures: [],
        coverage: result.coverage.map((c) =>
          c.operator === FAILING ? { ...c, status: "SCANNED" as const, error: undefined } : c
        ),
      };
    });

    const recovered = await getLiveScan();
    expect(recovered?.coverage.find((c) => c.operator === FAILING)?.status).toBe("SCANNED");

    nowMs += 61_000;
    await getLiveScan();
    expect(mockedScan.mock.calls.at(-1)?.[0]?.operators).toContain(FAILING);
  });
});

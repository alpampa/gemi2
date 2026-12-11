import {afterEach,beforeEach,describe,it,expect,vi} from "vitest";
import {GET} from "@/app/api/announcements/route";
import {getLiveScan} from "@/lib/agents/live-scan-cache";
import {getMonitorState} from "@/lib/agents/announcement-monitor";
vi.mock("@/lib/agents/live-scan-cache",()=>({getLiveScan:vi.fn()}));
vi.mock("@/lib/agents/announcement-monitor",()=>({getMonitorState:vi.fn()}));
const NOW=Date.parse("2026-12-11T09:00:00Z");
beforeEach(()=>{
  vi.spyOn(Date,"now").mockReturnValue(NOW);
  vi.mocked(getMonitorState).mockResolvedValue({events:[],storage:"memory",health:[],recentChanges:[],lastTick:null,archives:new Map()});
});
afterEach(()=>vi.restoreAllMocks());
describe("duyuru API'si gerçek kontrol saati",()=>{
  it("yeni tarama damgası istek başlangıcından sonra olsa da gelecekte sayılmaz",async()=>{
    vi.mocked(getLiveScan).mockImplementation(async()=>{
      const at=NOW+2_000;vi.mocked(Date.now).mockReturnValue(at);
      const checkedAt=new Date(at).toISOString();
      return {at,failures:[],coverage:[{operator:"Dentur Avrasya",status:"SCANNED",checkedAt}],snapshots:[{operator:"Dentur Avrasya",announcements:[{
        id:"clock-fixture",operator:"Dentur Avrasya",title:"Adalar seferleri iptal",body:"Adalar seferlerimiz gün boyu iptal edilmiştir.",
        type:"CANCELLED_TRIPS",publishedAt:"11.12.2026",publishedAtSource:"SOURCE",sourceVerified:true,checkedAt,
        sourceUrl:"https://www.denturavrasya.com/tr-TR/duyurular",
      }]}]};
    });
    const response=await GET();const body=await response.json();
    expect(response.status).toBe(200);expect(body.announcements).toHaveLength(1);
    expect(body.announcements[0].checkedAt).toBe(new Date(NOW+2_000).toISOString());
  });
  it("tarama yanıtı yoksa güncel kontrol veya iptal yok sonucu uydurmaz",async()=>{
    vi.mocked(getLiveScan).mockResolvedValue(null);
    const body=await (await GET()).json();
    expect(body.announcements).toEqual([]);
    expect(body.meta.coverage.filter((c:{status:string})=>c.status==="SCANNED")).toEqual([]);
  });
});

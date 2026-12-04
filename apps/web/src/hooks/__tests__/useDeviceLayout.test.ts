import { describe, expect, it } from "vitest";
import { detectDeviceLayout } from "@/hooks/useDeviceLayout";

/**
 * Cihaz algılama: kullanıcıya sorulmaz; genişlik + girdi yeteneği birlikte karar verir.
 * Bu testler karar sınırlarını kilitler; CSS kırılımları (md/lg + pointer-fine)
 * aynı sınırları kullanır — ikisi çelişirse yerleşim ile `data-device` ayrışır.
 */
describe("detectDeviceLayout", () => {
  it("dar ekranı telefon sayar", () => {
    expect(
      detectDeviceLayout({ width: 390, canHover: false, finePointer: false, maxTouchPoints: 5 })
    ).toBe("phone");
  });

  it("640–1023px arası dokunmatik ekranı tablet sayar", () => {
    expect(
      detectDeviceLayout({ width: 768, canHover: false, finePointer: false, maxTouchPoints: 5 })
    ).toBe("tablet");
  });

  it("1023px hâlâ tablet, 1024px fareli cihaz masaüstü", () => {
    expect(
      detectDeviceLayout({ width: 1023, canHover: true, finePointer: true, maxTouchPoints: 0 })
    ).toBe("tablet");
    expect(
      detectDeviceLayout({ width: 1024, canHover: true, finePointer: true, maxTouchPoints: 0 })
    ).toBe("desktop");
  });

  it("yatay tableti (1024px, dokunmatik) tablet sayar", () => {
    expect(
      detectDeviceLayout({ width: 1024, canHover: false, finePointer: false, maxTouchPoints: 10 })
    ).toBe("tablet");
  });

  it("dokunmatik ekranlı dizüstünü fare olduğu için masaüstü sayar", () => {
    // Windows hibrit dizüstü: maxTouchPoints > 0 ama birincil işaretçi fare.
    expect(
      detectDeviceLayout({ width: 1440, canHover: true, finePointer: true, maxTouchPoints: 10 })
    ).toBe("desktop");
  });

  it("geniş dokunmatik ekranı (tablet) masaüstü saymaz", () => {
    expect(
      detectDeviceLayout({ width: 1920, canHover: false, finePointer: false, maxTouchPoints: 10 })
    ).toBe("tablet");
  });

  it("telefon genişliğini girdi yeteneğinden bağımsız olarak telefon sayar", () => {
    expect(
      detectDeviceLayout({ width: 600, canHover: true, finePointer: true, maxTouchPoints: 0 })
    ).toBe("phone");
  });

  it("fine pointer olup hover olmayan cihazı masaüstü saymaz", () => {
    // Kalem (stylus) girdisi: (pointer: fine) true, (hover: hover) false.
    expect(
      detectDeviceLayout({ width: 1280, canHover: false, finePointer: true, maxTouchPoints: 1 })
    ).toBe("tablet");
  });
});

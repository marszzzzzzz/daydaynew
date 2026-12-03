import { describe, expect, it } from "vitest";
import { daysUntil, defaultRenewalEnd, latestRequest, leasesOverlap, nextDay, visibleRenewalLeases } from "./renewal";

describe("nextDay — 續約新租約由舊租約完結翌日開始", () => {
  it("月中", () => expect(nextDay("2027-02-14")).toBe("2027-02-15"));
  it("跨月、跨年", () => {
    expect(nextDay("2027-02-28")).toBe("2027-03-01");
    expect(nextDay("2026-12-31")).toBe("2027-01-01");
  });
});

describe("defaultRenewalEnd — 預設續一年", () => {
  it("由舊完結日加一年", () => expect(defaultRenewalEnd("2027-02-28")).toBe("2028-02-28"));
  it("閏年 2 月 29 日 → 翌年 2 月 28 日", () => expect(defaultRenewalEnd("2028-02-29")).toBe("2029-02-28"));
});

describe("leasesOverlap — 同一格仔嘅租約唔可以重疊", () => {
  const a = { startDate: "2026-03-01", endDate: "2027-02-28" };
  it("緊接（翌日開始）唔算重疊", () => expect(leasesOverlap(a, { startDate: "2027-03-01", endDate: "2028-02-29" })).toBe(false));
  it("同一日開始／完結算重疊", () => expect(leasesOverlap(a, { startDate: "2027-02-28", endDate: "2027-06-30" })).toBe(true));
  it("包住或者喺入面都算重疊", () => {
    expect(leasesOverlap(a, { startDate: "2026-01-01", endDate: "2028-01-01" })).toBe(true);
    expect(leasesOverlap(a, { startDate: "2026-05-01", endDate: "2026-06-01" })).toBe(true);
  });
  it("完全喺之前唔重疊", () => expect(leasesOverlap(a, { startDate: "2025-01-01", endDate: "2026-02-28" })).toBe(false));
});

describe("daysUntil", () => {
  it("今日完結 = 0，聽日 = 1，琴日 = -1", () => {
    expect(daysUntil("2026-12-03", "2026-12-03")).toBe(0);
    expect(daysUntil("2026-12-04", "2026-12-03")).toBe(1);
    expect(daysUntil("2026-12-02", "2026-12-03")).toBe(-1);
  });
  it("跨年", () => expect(daysUntil("2027-01-02", "2026-12-31")).toBe(2));
});

describe("latestRequest — 每份租約攞最新一個申請", () => {
  it("按 id 攞最大", () => {
    const r = latestRequest([
      { id: 3, leaseId: 1 },
      { id: 9, leaseId: 1 },
      { id: 5, leaseId: 1 },
    ]);
    expect(r?.id).toBe(9);
  });
  it("冇申請 → undefined", () => expect(latestRequest([])).toBeUndefined());
});

describe("visibleRenewalLeases — 租客頁面顯示邊幾份租約", () => {
  const today = "2026-12-03";
  const lease = (id: number, startDate: string, endDate: string) => ({ id, startDate, endDate });

  it("已經完咗嘅租約唔顯示", () => {
    const out = visibleRenewalLeases([lease(1, "2025-01-01", "2026-11-30"), lease(2, "2026-01-01", "2027-02-28")], [], today);
    expect(out.map((l) => l.id)).toEqual([2]);
  });

  it("續約出嚟、未開始嘅新租約唔另外顯示（喺舊租約入面顯示「已續約」）", () => {
    const out = visibleRenewalLeases([lease(1, "2026-03-01", "2027-02-28"), lease(2, "2027-03-01", "2028-02-29")], [2], today);
    expect(out.map((l) => l.id)).toEqual([1]);
  });

  it("舊租約完咗之後，新租約就自己顯示（可以再續）", () => {
    const out = visibleRenewalLeases([lease(1, "2025-03-01", "2026-02-28"), lease(2, "2026-03-01", "2027-02-28")], [2], today);
    expect(out.map((l) => l.id)).toEqual([2]);
  });

  it("按完結日期排", () => {
    const out = visibleRenewalLeases([lease(1, "2026-01-01", "2027-06-30"), lease(2, "2026-01-01", "2027-01-31")], [], today);
    expect(out.map((l) => l.id)).toEqual([2, 1]);
  });
});

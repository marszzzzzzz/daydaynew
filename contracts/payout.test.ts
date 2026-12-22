import { describe, expect, test } from "vitest";
import { buildPayoutRows, sameMoney, summarisePayouts, type PayoutInput } from "./payout";

const base: PayoutInput = { sales: [], payouts: [], statements: [] };
const sale = (tenantId: number, month: string, amount: number, count = 1) => ({ tenantId, tenantName: `租戶${tenantId}`, month, amount, count });
const payout = (tenantId: number, month: string, amount: number) => ({ tenantId, tenantName: `租戶${tenantId}`, month, amount, paidAt: "2026-12-05" });

describe("buildPayoutRows", () => {
  test("每個租戶每個月一行，新月份喺前", () => {
    const rows = buildPayoutRows({ ...base, sales: [sale(1, "2026-10", 100, 2), sale(2, "2026-11", 300), sale(1, "2026-11", 200, 3)] });

    expect(rows.map((r) => [r.month, r.tenantId, r.salesTotal, r.salesCount])).toEqual([
      ["2026-11", 1, 200, 3],
      ["2026-11", 2, 300, 1],
      ["2026-10", 1, 100, 2],
    ]);
  });

  test("未記錄轉賬就係未轉賬", () => {
    const [row] = buildPayoutRows({ ...base, sales: [sale(1, "2026-11", 200)] });

    expect(row).toMatchObject({ paid: null, changeSincePaid: 0, statementPayback: null });
  });

  test("記錄咗轉賬就帶返日期同當時金額", () => {
    const [row] = buildPayoutRows({ ...base, sales: [sale(1, "2026-11", 200)], payouts: [payout(1, "2026-11", 200)] });

    expect(row).toMatchObject({ paid: { amount: 200, paidAt: "2026-12-05" }, changeSincePaid: 0 });
  });

  test("轉賬後銷售有變，會計返差額（冇浮點誤差）", () => {
    const more = buildPayoutRows({ ...base, sales: [sale(1, "2026-11", 0.3)], payouts: [payout(1, "2026-11", 0.1)] });
    const less = buildPayoutRows({ ...base, sales: [sale(1, "2026-11", 150)], payouts: [payout(1, "2026-11", 200)] });

    expect(more[0].changeSincePaid).toBe(0.2);
    expect(less[0].changeSincePaid).toBe(-50);
  });

  test("轉賬後銷售全部刪走，轉賬記錄仍然要見到", () => {
    const rows = buildPayoutRows({ ...base, payouts: [payout(1, "2026-11", 200)] });

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ tenantName: "租戶1", salesTotal: 0, salesCount: 0, changeSincePaid: -200 });
  });

  test("已確認月結單嘅 payback 同而家銷售唔同先會提示", () => {
    const rows = buildPayoutRows({
      ...base,
      sales: [sale(1, "2026-11", 200), sale(2, "2026-11", 300)],
      statements: [{ tenantId: 1, month: "2026-11", payback: 180 }, { tenantId: 2, month: "2026-11", payback: 300 }],
    });

    expect(rows.map((r) => r.statementPayback)).toEqual([180, null]);
  });
});

describe("summarisePayouts", () => {
  test("分開計未轉賬、已轉賬同轉賬後有變嘅數目", () => {
    const rows = buildPayoutRows({
      ...base,
      sales: [sale(1, "2026-11", 0.1), sale(2, "2026-11", 0.2), sale(3, "2026-11", 550), sale(4, "2026-11", 70)],
      payouts: [payout(3, "2026-11", 500), payout(4, "2026-11", 70)],
    });

    expect(summarisePayouts(rows)).toEqual({ unpaidCount: 2, unpaidAmount: 0.3, paidCount: 2, paidAmount: 570, changedCount: 1 });
  });

  test("冇資料就全部係 0", () => {
    expect(summarisePayouts([])).toEqual({ unpaidCount: 0, unpaidAmount: 0, paidCount: 0, paidAmount: 0, changedCount: 0 });
  });
});

test("sameMoney 用仙比較，唔受浮點影響", () => {
  expect(sameMoney(0.1 + 0.2, 0.3)).toBe(true);
  expect(sameMoney(10, 10.01)).toBe(false);
});

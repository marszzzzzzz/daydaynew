/**
 * 每月轉賬：每個租戶每個月嘅銷售總額，同店主轉咗賬未。
 * - 金額 = 該租戶該月全部銷售（包括隱藏咗嘅，同月結單 payback 一致；租金唔扣）
 * - 撳「記錄已轉賬」嗰刻會存低金額同日期，之後改銷售唔會改到，只會提示差額
 * 純函數，前後端共用，方便測試。
 */

export type TenantMonthSales = { tenantId: number; tenantName: string; month: string; count: number; amount: number };
export type PayoutRecord = { tenantId: number; tenantName: string; month: string; amount: number; paidAt: string };

export type PayoutInput = {
  sales: readonly TenantMonthSales[];
  payouts: readonly PayoutRecord[];
  /** 已確認月結單嘅 payback */
  statements: readonly { tenantId: number; month: string; payback: number }[];
};

export type PayoutRow = {
  tenantId: number;
  tenantName: string;
  /** YYYY-MM */
  month: string;
  salesCount: number;
  salesTotal: number;
  /** null = 未轉賬 */
  paid: { amount: number; paidAt: string } | null;
  /** 轉賬之後銷售變咗幾多（而家 − 轉咗）；未轉賬或者冇變就係 0 */
  changeSincePaid: number;
  /** 已確認月結單嘅 payback，同而家銷售總額唔同先有值 */
  statementPayback: number | null;
};

export type PayoutSummary = { unpaidCount: number; unpaidAmount: number; paidCount: number; paidAmount: number; changedCount: number };

const cents = (n: number): number => Math.round(n * 100);
const keyOf = (r: { tenantId: number; month: string }): string => `${r.tenantId}|${r.month}`;
const sumMoney = (amounts: readonly number[]): number => amounts.reduce((n, a) => n + cents(a), 0) / 100;

/** 兩個金額一唔一樣（以仙比較，避免浮點誤差） */
export function sameMoney(a: number, b: number): boolean {
  return cents(a) === cents(b);
}

/** 每個租戶每個月一行，新月份喺前；有轉賬記錄但銷售已經刪走嘅都會列出 */
export function buildPayoutRows({ sales, payouts, statements }: PayoutInput): PayoutRow[] {
  const paidByKey = new Map(payouts.map((p) => [keyOf(p), p]));
  const paybackByKey = new Map(statements.map((s) => [keyOf(s), s.payback]));
  const withSales = new Set(sales.map(keyOf));
  const withoutSales = payouts.filter((p) => !withSales.has(keyOf(p))).map((p) => ({ ...p, count: 0, amount: 0 }));

  return [...sales, ...withoutSales]
    .map((s) => {
      const paid = paidByKey.get(keyOf(s));
      const payback = paybackByKey.get(keyOf(s));
      return {
        tenantId: s.tenantId,
        tenantName: s.tenantName,
        month: s.month,
        salesCount: s.count,
        salesTotal: s.amount,
        paid: paid ? { amount: paid.amount, paidAt: paid.paidAt } : null,
        changeSincePaid: paid ? (cents(s.amount) - cents(paid.amount)) / 100 : 0,
        statementPayback: payback !== undefined && !sameMoney(payback, s.amount) ? payback : null,
      };
    })
    .sort((a, b) => b.month.localeCompare(a.month) || a.tenantName.localeCompare(b.tenantName) || a.tenantId - b.tenantId);
}

export function summarisePayouts(rows: readonly PayoutRow[]): PayoutSummary {
  const unpaid = rows.filter((r) => !r.paid);
  const paid = rows.flatMap((r) => (r.paid ? [r.paid] : []));
  return {
    unpaidCount: unpaid.length,
    unpaidAmount: sumMoney(unpaid.map((r) => r.salesTotal)),
    paidCount: paid.length,
    paidAmount: sumMoney(paid.map((p) => p.amount)),
    changedCount: rows.filter((r) => r.changeSincePaid !== 0).length,
  };
}

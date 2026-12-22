import { getDb } from "./connection";
import { sales, tenantPayouts, tenants, tenantStatements } from "@db/schema";
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { PayoutRecord, TenantMonthSales } from "@contracts/payout";

// ─── 每月轉賬（租戶銷售收入轉返俾租戶） ───────────────────────

const saleMonth = sql<string>`substr(${sales.saleDate}, 1, 7)`;
const saleCount = sql<number>`count(*)`.mapWith(Number);
const saleSum = sql<number>`sum(${sales.totalAmount})`.mapWith(Number);

/** 每個租戶每個月嘅銷售總額；可以只計某租戶某月 */
export async function tenantMonthSales(only?: { tenantId: number; month: string }): Promise<TenantMonthSales[]> {
  return getDb()
    .select({ tenantId: tenants.id, tenantName: tenants.name, month: saleMonth, count: saleCount, amount: saleSum })
    .from(sales)
    .innerJoin(tenants, eq(tenants.id, sales.tenantId))
    .where(only && and(eq(sales.tenantId, only.tenantId), eq(saleMonth, only.month)))
    .groupBy(tenants.id, tenants.name, saleMonth);
}

/** 有格仔但冇對應租戶（嗰日冇租約）嘅銷售，按月份加總 */
export async function unassignedMonthSales(): Promise<{ month: string; count: number; amount: number }[]> {
  return getDb()
    .select({ month: saleMonth, count: saleCount, amount: saleSum })
    .from(sales)
    .where(and(isNotNull(sales.gridId), isNull(sales.tenantId)))
    .groupBy(saleMonth);
}

export async function listPayoutRecords(): Promise<PayoutRecord[]> {
  const rows = await getDb()
    .select({ tenantId: tenantPayouts.tenantId, tenantName: tenants.name, month: tenantPayouts.month, amount: tenantPayouts.amount, paidAt: tenantPayouts.paidAt })
    .from(tenantPayouts)
    .innerJoin(tenants, eq(tenants.id, tenantPayouts.tenantId));
  return rows.map((r) => ({ ...r, amount: Number(r.amount) }));
}

export async function listStatementPaybacks(): Promise<{ tenantId: number; month: string; payback: number }[]> {
  const rows = await getDb()
    .select({ tenantId: tenantStatements.tenantId, month: tenantStatements.month, payback: tenantStatements.totalPayback })
    .from(tenantStatements);
  return rows.map((r) => ({ ...r, payback: Number(r.payback) }));
}

/** 記錄轉賬；同一租戶同一月份已經有記錄就唔會改，回 false */
export async function insertPayout(data: typeof tenantPayouts.$inferInsert): Promise<boolean> {
  const rows = await getDb()
    .insert(tenantPayouts)
    .values(data)
    .onConflictDoNothing({ target: [tenantPayouts.tenantId, tenantPayouts.month] })
    .returning({ id: tenantPayouts.id });
  return rows.length > 0;
}

/** 刪走轉賬記錄（改回未轉賬）；冇記錄就回 false */
export async function deletePayout(tenantId: number, month: string): Promise<boolean> {
  const rows = await getDb()
    .delete(tenantPayouts)
    .where(and(eq(tenantPayouts.tenantId, tenantId), eq(tenantPayouts.month, month)))
    .returning({ id: tenantPayouts.id });
  return rows.length > 0;
}

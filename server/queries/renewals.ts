import { getDb } from "./connection";
import { grids, leaseRenewals, leases, tenants } from "@db/schema";
import { and, desc, eq, gte, inArray, lte, ne, sql } from "drizzle-orm";

// ─── 續約申請 ─────────────────────────────────────────────────

export async function setTenantRenewal(tenantId: number, enabled: boolean) {
  await getDb().update(tenants).set({ renewalEnabled: enabled }).where(eq(tenants.id, tenantId));
}

export async function listRenewalsByLeases(leaseIds: number[]) {
  if (leaseIds.length === 0) return [];
  return getDb().select().from(leaseRenewals).where(inArray(leaseRenewals.leaseId, leaseIds));
}

export async function findRenewalById(id: number) {
  const rows = await getDb().select().from(leaseRenewals).where(eq(leaseRenewals.id, id)).limit(1);
  return rows[0] ?? null;
}

/** 租約已經有批准咗嘅續約（即係已經開咗新租約） */
export async function findApprovedRenewal(leaseId: number) {
  const rows = await getDb()
    .select()
    .from(leaseRenewals)
    .where(and(eq(leaseRenewals.leaseId, leaseId), eq(leaseRenewals.status, "approved")))
    .limit(1);
  return rows[0] ?? null;
}

/** 新增 pending 申請；同一份租約已經有 pending 就由 unique index 擋（lease_renewal_pending_uq） */
export async function insertRenewal(data: { leaseId: number; tenantId: number; message: string }) {
  const [{ id }] = await getDb().insert(leaseRenewals).values(data).returning({ id: leaseRenewals.id });
  return id;
}

/**
 * 只會郁仍然係 pending 嘅申請（防止兩個人同時批／拒）；回傳有冇改到。
 */
export async function decidePendingRenewal(
  id: number,
  data: { status: "approved" | "rejected" | "cancelled"; reply?: string; decidedBy?: number | null; newLeaseId?: number | null },
): Promise<boolean> {
  const rows = await getDb()
    .update(leaseRenewals)
    .set({ ...data, decidedAt: new Date() })
    .where(and(eq(leaseRenewals.id, id), eq(leaseRenewals.status, "pending")))
    .returning({ id: leaseRenewals.id });
  return rows.length > 0;
}

/** 批准途中開租約失敗：撥返做 pending */
export async function revertRenewalToPending(id: number) {
  await getDb()
    .update(leaseRenewals)
    .set({ status: "pending", decidedAt: null, decidedBy: null, newLeaseId: null })
    .where(eq(leaseRenewals.id, id));
}

export async function setRenewalNewLease(id: number, newLeaseId: number) {
  await getDb().update(leaseRenewals).set({ newLeaseId }).where(eq(leaseRenewals.id, id));
}

/** 店主列表：處理緊嘅排最前，其餘最新先 */
export async function listRenewals(limit = 300) {
  return getDb()
    .select({
      id: leaseRenewals.id,
      leaseId: leaseRenewals.leaseId,
      tenantId: leaseRenewals.tenantId,
      status: leaseRenewals.status,
      message: leaseRenewals.message,
      reply: leaseRenewals.reply,
      newLeaseId: leaseRenewals.newLeaseId,
      requestedAt: leaseRenewals.requestedAt,
      decidedAt: leaseRenewals.decidedAt,
      tenantName: tenants.name,
      gridCode: grids.code,
      lease: {
        startDate: leases.startDate,
        endDate: leases.endDate,
        monthlyRent: leases.monthlyRent,
        deposit: leases.deposit,
        rentFreeDays: leases.rentFreeDays,
        status: leases.status,
      },
    })
    .from(leaseRenewals)
    .innerJoin(leases, eq(leaseRenewals.leaseId, leases.id))
    .leftJoin(tenants, eq(leaseRenewals.tenantId, tenants.id))
    .leftJoin(grids, eq(leases.gridId, grids.id))
    .orderBy(sql`(${leaseRenewals.status} = 'pending') desc`, desc(leaseRenewals.id))
    .limit(limit);
}

// ─── 同一格仔前後腳嘅租約 ──────────────────────────────────────

/** 同一格仔有冇生效中、日期重疊嘅租約（excludeId = 改緊嘅嗰份） */
export async function findOverlappingActiveLease(gridId: number, startDate: string, endDate: string, excludeId?: number) {
  const conds = [eq(leases.gridId, gridId), eq(leases.status, "active"), lte(leases.startDate, endDate), gte(leases.endDate, startDate)];
  if (excludeId !== undefined) conds.push(ne(leases.id, excludeId));
  const rows = await getDb().select().from(leases).where(and(...conds)).limit(1);
  return rows[0] ?? null;
}

/** 同一格仔仲有冇其他生效中嘅租約（終止租約時決定格仔係咪變返招租） */
export async function hasOtherActiveLease(gridId: number, excludeId: number) {
  const rows = await getDb()
    .select({ id: leases.id })
    .from(leases)
    .where(and(eq(leases.gridId, gridId), eq(leases.status, "active"), ne(leases.id, excludeId)))
    .limit(1);
  return rows.length > 0;
}

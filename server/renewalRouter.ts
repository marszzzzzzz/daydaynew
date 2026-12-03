/**
 * 續約申請：店主逐個租戶開放；租客喺租戶專區撳「申請續約」（可以留言），
 * 店主喺 05 租約管理決定新租期、月租、按金後批准（開一份新租約，舊租約完結翌日開始）或者拒絕。
 */
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { adminQuery, authedQuery } from "./middleware";
import { rootCause } from "./bootstrap";
import * as q from "./queries/shop";
import * as rq from "./queries/renewals";
import { hkDateOf } from "@contracts/leaseRent";
import { RENEWAL_MESSAGE_MAX, RENEWAL_REPLY_MAX, daysUntil, latestRequest, leasesOverlap, visibleRenewalLeases } from "@contracts/renewal";

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "日期格式須為 YYYY-MM-DD");
const money = z
  .number()
  .nonnegative("金額不可為負數")
  .transform((n) => n.toFixed(2));

/** 同一格仔唔可以有日期重疊、生效中嘅租約（續約可以前後腳） */
export async function assertNoOverlap(gridId: number, startDate: string, endDate: string, excludeId?: number) {
  const clash = await rq.findOverlappingActiveLease(gridId, startDate, endDate, excludeId);
  if (clash) {
    throw new TRPCError({ code: "CONFLICT", message: `呢個格仔已有生效中嘅租約（${clash.startDate} → ${clash.endDate}），新租約日期唔可以重疊` });
  }
}

async function tenantOf(userId: number) {
  const tenant = await q.findTenantByUserId(userId);
  if (!tenant) throw new TRPCError({ code: "NOT_FOUND", message: "你嘅戶口未連結租戶檔案，請先聯絡店主" });
  return tenant;
}

type RenewalRow = Awaited<ReturnType<typeof rq.listRenewalsByLeases>>[number];
const publicRequest = (r: RenewalRow | undefined) =>
  r ? { id: r.id, status: r.status, message: r.message, reply: r.reply, requestedAt: r.requestedAt, decidedAt: r.decidedAt } : null;

export const renewalTenantProcedures = {
  /** 租戶專區：自己嘅租約、續約狀況；店主未開放就 enabled = false */
  myRenewal: authedQuery.query(async ({ ctx }) => {
    const tenant = await q.findTenantByUserId(ctx.user.id);
    if (!tenant) return null;
    const today = hkDateOf(new Date());
    if (!tenant.renewalEnabled) return { enabled: false as const, today, leases: [] };

    const leases = await q.findActiveLeasesByTenant(tenant.id);
    const requests = await rq.listRenewalsByLeases(leases.map((l) => l.id));
    const successorIds = requests.filter((r) => r.status === "approved" && r.newLeaseId).map((r) => r.newLeaseId as number);
    const byId = new Map(leases.map((l) => [l.id, l]));

    return {
      enabled: true as const,
      today,
      leases: visibleRenewalLeases(leases, successorIds, today).map((l) => {
        const request = latestRequest(requests.filter((r) => r.leaseId === l.id));
        const next = request?.status === "approved" && request.newLeaseId ? byId.get(request.newLeaseId) : undefined;
        return {
          leaseId: l.id,
          gridCode: l.gridCode,
          startDate: l.startDate,
          endDate: l.endDate,
          monthlyRent: l.monthlyRent,
          daysLeft: daysUntil(l.endDate, today),
          request: publicRequest(request),
          renewedTo: next ? { leaseId: next.id, startDate: next.startDate, endDate: next.endDate, monthlyRent: next.monthlyRent } : null,
        };
      }),
    };
  }),

  requestRenewal: authedQuery
    .input(z.object({ leaseId: z.number().int(), message: z.string().trim().max(RENEWAL_MESSAGE_MAX, `留言最多 ${RENEWAL_MESSAGE_MAX} 字`).optional() }))
    .mutation(async ({ ctx, input }) => {
      const tenant = await tenantOf(ctx.user.id);
      if (!tenant.renewalEnabled) throw new TRPCError({ code: "FORBIDDEN", message: "續約申請未開放，請聯絡店主" });
      const lease = (await q.findActiveLeasesByTenant(tenant.id)).find((l) => l.id === input.leaseId);
      if (!lease) throw new TRPCError({ code: "NOT_FOUND", message: "搵唔到你呢份租約" });
      if (await rq.findApprovedRenewal(lease.id)) throw new TRPCError({ code: "CONFLICT", message: "呢份租約已經續咗約" });
      try {
        const id = await rq.insertRenewal({ leaseId: lease.id, tenantId: tenant.id, message: input.message ?? "" });
        return { id };
      } catch (e) {
        if (rootCause(e).includes("lease_renewal_pending_uq")) {
          throw new TRPCError({ code: "CONFLICT", message: "你已經申請咗，店主處理緊" });
        }
        throw e;
      }
    }),

  cancelRenewal: authedQuery.input(z.object({ id: z.number().int() })).mutation(async ({ ctx, input }) => {
    const tenant = await tenantOf(ctx.user.id);
    const req = await rq.findRenewalById(input.id);
    if (!req || req.tenantId !== tenant.id) throw new TRPCError({ code: "NOT_FOUND", message: "搵唔到呢個申請" });
    if (!(await rq.decidePendingRenewal(input.id, { status: "cancelled" }))) {
      throw new TRPCError({ code: "CONFLICT", message: "店主已經處理咗呢個申請，唔可以取消" });
    }
    return { ok: true };
  }),
};

export const renewalAdminProcedures = {
  /** 店主開放／收返某租戶嘅續約申請 */
  setTenantRenewal: adminQuery.input(z.object({ id: z.number().int(), enabled: z.boolean() })).mutation(async ({ input }) => {
    if (!(await q.findTenantById(input.id))) throw new TRPCError({ code: "NOT_FOUND", message: "搵唔到呢個租戶" });
    await rq.setTenantRenewal(input.id, input.enabled);
    return { ok: true, enabled: input.enabled };
  }),

  listRenewals: adminQuery.query(() => rq.listRenewals()),

  /** 批准：開新租約（同一格仔、同一租戶），日期唔可以同其他生效租約重疊 */
  approveRenewal: adminQuery
    .input(
      z.object({
        id: z.number().int(),
        startDate: dateStr,
        endDate: dateStr,
        monthlyRent: money,
        deposit: money,
        rentFreeDays: z.number().int().min(0).default(0),
        reply: z.string().trim().max(RENEWAL_REPLY_MAX).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const req = await rq.findRenewalById(input.id);
      if (!req) throw new TRPCError({ code: "NOT_FOUND", message: "搵唔到呢個申請" });
      if (req.status !== "pending") throw new TRPCError({ code: "CONFLICT", message: "呢個申請已經處理咗" });
      const lease = (await q.listLeases()).find((l) => l.id === req.leaseId);
      if (!lease) throw new TRPCError({ code: "NOT_FOUND", message: "搵唔到原本嘅租約" });
      if (input.endDate <= input.startDate) throw new TRPCError({ code: "BAD_REQUEST", message: "結束日期必須遲過開始日期" });
      if (leasesOverlap(lease, input)) {
        throw new TRPCError({ code: "CONFLICT", message: `新租約要喺原本租約完結（${lease.endDate}）之後先開始` });
      }
      await assertNoOverlap(lease.gridId, input.startDate, input.endDate);

      // 先鎖住申請（pending → approved），防止重複批；開租約失敗就撥返
      if (!(await rq.decidePendingRenewal(input.id, { status: "approved", reply: input.reply ?? "", decidedBy: ctx.user.id }))) {
        throw new TRPCError({ code: "CONFLICT", message: "呢個申請已經處理咗" });
      }
      try {
        const leaseId = await q.createLease({
          gridId: lease.gridId,
          tenantId: lease.tenantId,
          startDate: input.startDate,
          endDate: input.endDate,
          rentFreeDays: input.rentFreeDays,
          monthlyRent: input.monthlyRent,
          deposit: input.deposit,
          note: `續約自 ${lease.startDate} → ${lease.endDate} 嘅租約`,
        });
        await rq.setRenewalNewLease(input.id, leaseId);
        await q.setGridStatus(lease.gridId, "occupied");
        const assigned = await q.assignSalesToLeases();
        return { ok: true, leaseId, assigned };
      } catch (e) {
        await rq.revertRenewalToPending(input.id);
        throw e;
      }
    }),

  rejectRenewal: adminQuery
    .input(z.object({ id: z.number().int(), reply: z.string().trim().max(RENEWAL_REPLY_MAX).optional() }))
    .mutation(async ({ ctx, input }) => {
      if (!(await rq.findRenewalById(input.id))) throw new TRPCError({ code: "NOT_FOUND", message: "搵唔到呢個申請" });
      if (!(await rq.decidePendingRenewal(input.id, { status: "rejected", reply: input.reply ?? "", decidedBy: ctx.user.id }))) {
        throw new TRPCError({ code: "CONFLICT", message: "呢個申請已經處理咗" });
      }
      return { ok: true };
    }),
};

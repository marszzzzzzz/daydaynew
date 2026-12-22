/**
 * 每月轉賬（後台 05 租約管理）：列出每個租戶每個月嘅銷售總額，店主轉咗賬就記錄低，撳錯可以改返。
 * 呢度只係記錄，唔會真係轉錢。
 */
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { adminQuery } from "./middleware";
import * as q from "./queries/shop";
import * as pq from "./queries/payouts";
import { hkDateOf, hkMonthOf } from "@contracts/leaseRent";
import { buildPayoutRows, sameMoney } from "@contracts/payout";

const payoutKey = z.object({
  tenantId: z.number().int(),
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "月份格式須為 YYYY-MM"),
});

export const payoutAdminProcedures = {
  listPayouts: adminQuery.query(async () => {
    const [sales, payouts, statements, unassigned] = await Promise.all([pq.tenantMonthSales(), pq.listPayoutRecords(), pq.listStatementPaybacks(), pq.unassignedMonthSales()]);
    return { rows: buildPayoutRows({ sales, payouts, statements }), unassigned };
  }),

  /** expectedAmount = 店主喺畫面見到嘅金額；同伺服器計出嚟唔同就唔記錄，費事記錯數 */
  markPayoutPaid: adminQuery
    .input(payoutKey.extend({ expectedAmount: z.number().nonnegative(), paidAt: z.iso.date("日期格式須為 YYYY-MM-DD").optional() }))
    .mutation(async ({ ctx, input }) => {
      const { tenantId, month } = input;
      const now = new Date();
      const paidAt = input.paidAt ?? hkDateOf(now);
      if (month > hkMonthOf(now)) throw new TRPCError({ code: "BAD_REQUEST", message: "未到嘅月份唔可以記錄轉賬" });
      if (paidAt > hkDateOf(now)) throw new TRPCError({ code: "BAD_REQUEST", message: "轉賬日期唔可以遲過今日" });

      const tenant = await q.findTenantById(tenantId);
      if (!tenant) throw new TRPCError({ code: "NOT_FOUND", message: "搵唔到租戶" });
      const [current] = await pq.tenantMonthSales({ tenantId, month });
      if (!current) throw new TRPCError({ code: "BAD_REQUEST", message: `${tenant.name} ${month} 冇銷售，唔使轉賬` });
      if (!sameMoney(current.amount, input.expectedAmount)) {
        throw new TRPCError({ code: "CONFLICT", message: `${tenant.name} ${month} 嘅銷售啱啱有變，而家係 $${current.amount.toFixed(2)}。未有記錄轉賬，請核對後再撳` });
      }
      const saved = await pq.insertPayout({ tenantId, month, amount: current.amount.toFixed(2), paidAt, createdBy: ctx.user.id });
      if (!saved) throw new TRPCError({ code: "CONFLICT", message: `${tenant.name} ${month} 已經記錄咗轉賬` });
      return { ok: true as const };
    }),

  markPayoutUnpaid: adminQuery.input(payoutKey).mutation(async ({ input }) => {
    if (!(await pq.deletePayout(input.tenantId, input.month))) throw new TRPCError({ code: "NOT_FOUND", message: "搵唔到呢個轉賬記錄" });
    return { ok: true as const };
  }),
};

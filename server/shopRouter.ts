import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { sql, eq, like } from "drizzle-orm";
import { createRouter, publicQuery, authedQuery, adminQuery, staffQuery } from "./middleware";
import { withDbRetry, dbStatus, rootCause } from "./bootstrap";
import { getDb } from "./queries/connection";
import { users, tenants, grids } from "@db/schema";
import {
  ensureGridLayout,
  seedDemoBusiness,
  clearDemoBusiness,
  ensureDemoAccounts,
  DEMO_PREFIX,
  DEMO_OWNER,
  DEMO_TENANT,
} from "../db/seed-lib";
import * as q from "./queries/shop";
import { rankProducts } from "./salesRanking";
import { buildRentSchedule, hkDateOf, hkMonthOf, leaseMonthKind, monthsOfLease, type RentRecordLite } from "@contracts/leaseRent";
import { PAYROLL_RATE_PERCENT, buildStatement, parseStatementLines, sameStatement } from "@contracts/statement";
import { env } from "./lib/env";
import { assertNoOverlap, renewalAdminProcedures, renewalTenantProcedures } from "./renewalRouter";
import * as rq from "./queries/renewals";

function assertDemoMode() {
  if (!env.demoMode) {
    throw new TRPCError({ code: "FORBIDDEN", message: "示範模式已關閉（DEMO_MODE=false），唔可以生成示範資料或 demo 戶口" });
  }
}
import { contactSchema } from "@contracts/onboarding";
import { normalizeGridCode } from "@contracts/gridLayout";

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "日期格式須為 YYYY-MM-DD");
const monthStr = z.string().regex(/^\d{4}-\d{2}$/, "月份格式須為 YYYY-MM");
const timeStr = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "時間格式須為 HH:MM（24 小時制）");

/** 店員只可以改／刪自己建立嘅銷售記錄；店主無限制 */
async function assertSaleEditable(saleId: number, user: { id: number; role: string }) {
  const sale = await q.findSaleById(saleId);
  if (!sale) throw new TRPCError({ code: "NOT_FOUND", message: "搵唔到呢條銷售記錄" });
  if (user.role !== "admin" && sale.createdBy !== user.id) {
    throw new TRPCError({ code: "FORBIDDEN", message: "店員只可以修改自己輸入嘅記錄" });
  }
  return sale;
}

/**
 * 改銷售記錄嘅格仔或者日期之後，按「銷售日期落喺邊份租約期」重新計租戶。
 * 冇改格仔同日期就唔郁（保留原本租戶）。改做店舖直銷會順手取消隱藏（直銷唔會出現喺租客頁面）。
 */
async function reassignSaleTenant(
  sale: { gridId: number | null; tenantId: number | null; saleDate: string },
  newGridId: number | null | undefined,
  newSaleDate: string | undefined,
): Promise<{ patch: Partial<{ gridId: number | null; tenantId: number | null; hidden: boolean }>; tenantName: string | null }> {
  const gridChanged = newGridId !== undefined && newGridId !== sale.gridId;
  const dateChanged = newSaleDate !== undefined && newSaleDate !== sale.saleDate;
  const currentName = async () => (sale.tenantId ? (await q.findTenantById(sale.tenantId))?.name ?? null : null);
  if (!gridChanged && !dateChanged) return { patch: {}, tenantName: await currentName() };

  const gridId = newGridId !== undefined ? newGridId : sale.gridId;
  if (gridId === null) return { patch: { gridId: null, tenantId: null, hidden: false }, tenantName: null };
  if (gridChanged && !(await q.findGridById(gridId))) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "搵唔到呢個格仔" });
  }
  const tenantId = await q.findLeaseTenantOnDate(gridId, newSaleDate ?? sale.saleDate);
  const tenantName = tenantId ? (await q.findTenantById(tenantId))?.name ?? null : null;
  return { patch: { gridId, tenantId }, tenantName };
}
const money = z
  .number()
  .nonnegative("金額不可為負數")
  .transform((n) => n.toFixed(2));

function csvEscape(v: string | number | null | undefined): string {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function toCsv(headers: string[], rows: (string | number | null | undefined)[][]): string {
  return [headers.join(","), ...rows.map((r) => r.map(csvEscape).join(","))].join("\n");
}

/** CSV parser：支援引號欄位、CRLF、欄位內 tab */
function parseCsvText(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cur += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ",") {
      row.push(cur);
      cur = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cur);
      cur = "";
      if (row.some((v) => v.trim() !== "")) rows.push(row);
      row = [];
    } else {
      cur += c;
    }
  }
  row.push(cur);
  if (row.some((v) => v.trim() !== "")) rows.push(row);
  return rows;
}

/** 解析 POS「商品銷售_明細」CSV（按欄位名搵欄，唔靠固定位置） */
export function parsePosCsv(text: string):
  | { error: string }
  | {
      period: { start: string; end: string; defaultDate: string } | null;
      items: { row: number; name: string; qty: number; amount: string; unitPrice: string; category: string; gridCode: string | null; note: string }[];
      errors: { row: number; message: string }[];
      skippedRent: number;
    } {
  const rows = parseCsvText(text.replace(/^\uFEFF/, ""));
  const pm = text.slice(0, 400).match(/(\d{4}-\d{2}-\d{2})\s*[\d-]*\s*至\s*(\d{4}-\d{2}-\d{2})/);
  let period: { start: string; end: string; defaultDate: string } | null = null;
  if (pm) {
    // 結束時間係翌日朝早（例如 07-31 10:00），即係最後一個營業日係結束日前一日
    const d = new Date(pm[2] + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() - 1);
    const last = d.toISOString().slice(0, 10);
    period = { start: pm[1], end: pm[2], defaultDate: last < pm[1] ? pm[1] : last };
  }
  const h = rows.findIndex((r) => r.some((c) => c.trim() === "商品名稱"));
  if (h < 0) return { error: "唔係 POS「商品銷售_明細」格式：搵唔到欄位標題（行號,商品編號,商品名稱,…）" };
  const head = rows[h].map((c) => c.trim());
  const col = (name: string) => head.indexOf(name);
  const c = {
    no: col("商品編號"),
    name: col("商品名稱"),
    spec: col("規格"),
    qty: col("數量"),
    amount: col("銷售金額"),
    cat: col("商品分類"),
    barcode: col("商品條碼"),
  };
  if (c.name < 0 || c.qty < 0 || c.amount < 0 || c.cat < 0) {
    return { error: "POS 檔缺少必要欄位（商品名稱、數量、銷售金額、商品分類）" };
  }
  const clean = (v: string | undefined) => (v ?? "").replace(/\t/g, " ").replace(/\s+/g, " ").trim();
  const items = [];
  const errors: { row: number; message: string }[] = [];
  let skippedRent = 0;
  for (let i = h + 1; i < rows.length; i++) {
    const r = rows[i];
    const first = clean(r[0]);
    if (!first || first.startsWith("合計")) continue;
    const row = i + 1;
    const name = clean(r[c.name]);
    const category = clean(r[c.cat]);
    const qty = Number(clean(r[c.qty]));
    const amount = Number(clean(r[c.amount]));
    if (/租金|按金/.test(category)) {
      skippedRent++;
      continue;
    }
    if (!name || name === "-") {
      errors.push({ row, message: "商品名稱空白" });
      continue;
    }
    if (!Number.isFinite(qty) || qty <= 0 || !Number.isInteger(qty)) {
      errors.push({ row, message: `數量錯誤：${clean(r[c.qty])}` });
      continue;
    }
    if (!Number.isFinite(amount) || amount < 0) {
      errors.push({ row, message: `銷售金額錯誤：${clean(r[c.amount])}` });
      continue;
    }
    const gm = category.match(/^(\d{1,3})\s*格$/);
    const gridCode = gm ? gm[1].padStart(3, "0") : null;
    const extras = [
      c.no >= 0 && clean(r[c.no]) ? `編號 ${clean(r[c.no])}` : "",
      c.spec >= 0 && clean(r[c.spec]) && clean(r[c.spec]) !== "-" ? `規格 ${clean(r[c.spec])}` : "",
      category && category !== "-" ? `分類 ${category}` : "",
      c.barcode >= 0 && clean(r[c.barcode]) && clean(r[c.barcode]) !== "-" ? `條碼 ${clean(r[c.barcode])}` : "",
    ].filter(Boolean);
    items.push({
      row,
      name: name.slice(0, 200),
      qty,
      amount: amount.toFixed(2),
      unitPrice: (amount / qty).toFixed(2),
      category,
      gridCode,
      note: extras.join(" · "),
    });
  }
  return { period, items, errors, skippedRent };
}

/** 實時計某租戶某月嘅月結單（銷售 + 租約逐月租金） */
async function computeStatement(tenantId: number, month: string) {
  const [salesByGrid, allLeases, rentRecords] = await Promise.all([q.tenantMonthSalesByGrid(tenantId, month), q.listLeases(), q.listRentRecordsForLeases()]);
  const leases = allLeases.filter((l) => l.tenantId === tenantId).map((l) => ({ ...l, gridCode: l.gridCode ?? "" }));
  const leaseIds = new Set(leases.map((l) => l.id));
  return buildStatement({
    month,
    currentMonth: hkMonthOf(new Date()),
    payrollRatePercent: PAYROLL_RATE_PERCENT,
    sales: salesByGrid.filter((r): r is typeof r & { gridId: number } => r.gridId !== null).map((r) => ({ gridId: r.gridId, gridCode: r.gridCode, amount: r.amount })),
    leases,
    records: rentRecords.filter((r) => leaseIds.has(r.leaseId)),
  });
}

export const shopRouter = createRouter({
  /** 宣傳頁公開統計 */
  publicStats: publicQuery.query(() => withDbRetry(() => q.publicStats())),

  /** 宣傳頁格仔牆（只暴露編號、尺寸、狀態） */
  publicGridWall: publicQuery.query(() =>
    withDbRetry(async () => {
      const rows = await q.listGrids();
      return rows.map((g) => ({ code: g.code, size: g.size, status: g.status, monthlyRent: g.monthlyRent }));
    }),
  ),

  /** 資料庫健康檢查（公開，方便診斷） */
  dbHealth: publicQuery.query(() => dbStatus()),

  // ─── 租戶（任何已登入用戶；以連結嘅租戶檔案為準） ──────────

  myTenantProfile: authedQuery.query(async ({ ctx }) => {
    const tenant = await q.findTenantByUserId(ctx.user.id);
    return tenant ?? null;
  }),

  mySales: authedQuery
    .input(z.object({ month: monthStr.optional() }))
    .query(async ({ ctx, input }) => {
      const tenant = await q.findTenantByUserId(ctx.user.id);
      if (!tenant) return null;
      return q.listSalesByTenant(tenant.id, input.month);
    }),

  /** 租戶專區：總銷售 + 按貨品合計（month 留空 = 全部） */
  myItems: authedQuery
    .input(z.object({ month: monthStr.optional(), gridCode: z.string().regex(/^\d{3}$/).optional() }))
    .query(async ({ ctx, input }) => {
      const tenant = await q.findTenantByUserId(ctx.user.id);
      if (!tenant) return null;
      const [months, saleGrids, leases] = await Promise.all([
        q.tenantSaleMonths(tenant.id),
        q.tenantSaleGrids(tenant.id),
        q.findActiveLeasesByTenant(tenant.id),
      ]);
      // 格仔選單 = 現時租緊嘅格仔 + 以前有銷售嘅格仔
      const gridCodes = [...new Set([...leases.map((l) => l.gridCode).filter((c): c is string => !!c), ...saleGrids])].sort();
      // 只可以揀自己嘅格仔；銷售查詢本身亦限死 tenantId
      const grid = input.gridCode && gridCodes.includes(input.gridCode) ? await q.findGridByCode(input.gridCode) : null;
      const summary = await q.tenantItemSummary(tenant.id, input.month, grid?.id);
      return {
        tenant: { name: tenant.name },
        /** 租戶自己可以改嘅聯絡資料（第一次登入引導用） */
        contact: { phone: tenant.phone ?? "", email: tenant.email ?? "" },
        /** 店主有冇批准銷售分析（走勢圖） */
        analyticsEnabled: tenant.analyticsEnabled,
        // 續約後同一格仔可以有前後兩份租約，格仔只列一次
        grids: [...new Set(leases.map((l) => l.gridCode).filter((c): c is string => !!c))],
        gridOptions: gridCodes,
        gridCode: grid?.code ?? null,
        months,
        ...summary,
      };
    }),

  /** 租戶自己更新聯絡電話同電郵（租戶名只可以由店主改） */
  updateMyContact: authedQuery.input(contactSchema).mutation(async ({ ctx, input }) => {
    const tenant = await q.findTenantByUserId(ctx.user.id);
    if (!tenant) throw new TRPCError({ code: "NOT_FOUND", message: "你嘅戶口未連結租戶檔案，請先聯絡店主" });
    await q.updateTenant(tenant.id, { phone: input.phone, email: input.email });
    return input;
  }),

  /** 租戶專區走勢：日／週／月總銷售 + 頭 5 位貨品；可以按格仔篩 */
  myTrend: authedQuery
    .input(
      z.object({
        granularity: z.enum(["day", "week", "month"]),
        from: dateStr,
        to: dateStr,
        gridCode: z.string().regex(/^\d{3}$/).optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      if (input.from > input.to) throw new TRPCError({ code: "BAD_REQUEST", message: "開始日期唔可以遲過結束日期" });
      const days = (Date.parse(input.to) - Date.parse(input.from)) / 86400000;
      const cap = { day: 186, week: 3 * 366, month: 10 * 366 }[input.granularity];
      if (days > cap) throw new TRPCError({ code: "BAD_REQUEST", message: "期間太長，請揀較粗嘅時段（週／月）" });
      const tenant = await q.findTenantByUserId(ctx.user.id);
      if (!tenant) return null;
      if (!tenant.analyticsEnabled) {
        throw new TRPCError({ code: "FORBIDDEN", message: "銷售分析未開通，請聯絡店主" });
      }
      // 只可以篩自己有份嘅格仔（銷售查詢本身已經限死 tenantId）
      const grid = input.gridCode ? await q.findGridByCode(input.gridCode) : null;
      return q.tenantTrend(tenant.id, input.granularity, input.from, input.to, grid?.id);
    }),

  ...renewalTenantProcedures,

  mySummary: authedQuery.query(async ({ ctx }) => {
    const tenant = await q.findTenantByUserId(ctx.user.id);
    if (!tenant) return null;
    const stats = await q.tenantStats(tenant.id);
    return { tenant, stats };
  }),

  // ─── 店主 Admin ──────────────────────────────────────────

  admin: createRouter({
    stats: adminQuery.query(() => q.adminStats()),
    ...renewalAdminProcedures,

    // ─── 示範資料生成器 ─────────────────────────────────
    /** 狀態：格仔數、示範租戶數、demo 戶口是否存在 */
    demoStatus: adminQuery.query(() =>
      withDbRetry(async () => {
        const db = getDb();
        const [g] = await db.select({ count: sql<number>`count(*)` }).from(grids);
        const [t] = await db.select({ count: sql<number>`count(*)` }).from(tenants).where(like(tenants.name, `${DEMO_PREFIX}%`));
        const demoUsers = await db
          .select({ unionId: users.unionId })
          .from(users)
          .where(like(users.unionId, "local:demo-%"));
        return {
          grids: Number(g?.count ?? 0),
          demoTenants: Number(t?.count ?? 0),
          demoAccounts: demoUsers.map((u) => u.unionId.replace("local:", "")),
          expectedGrids: 70,
          demoMode: env.demoMode,
          demoCredentials: { owner: DEMO_OWNER.username, tenant: DEMO_TENANT.username, password: DEMO_OWNER.password },
        };
      }),
    ),

    /** 初始化 / 補齊 70 格佈局（7 層 × 10 直行，編號 001–070；第 3、4 層（全部 10 直行）係大格；已存在跳過） */
    initGrids: adminQuery.mutation(() =>
      withDbRetry(async () => {
        const added = await ensureGridLayout(getDb());
        return { ok: true, added };
      }),
    ),

    /** 生成示範營業資料（租戶＋租約＋40 日銷售＋租金按金）；已有示範租戶時拒絕 */
    generateDemoData: adminQuery.mutation(() =>
      withDbRetry(async () => {
        assertDemoMode();
        const db = getDb();
        const [t] = await db.select({ count: sql<number>`count(*)` }).from(tenants).where(like(tenants.name, `${DEMO_PREFIX}%`));
        if (Number(t?.count ?? 0) > 0) {
          throw new TRPCError({ code: "CONFLICT", message: "已有示範資料，請先「清除示範資料」再生成" });
        }
        await ensureGridLayout(db);
        const result = await seedDemoBusiness(db);
        await ensureDemoAccounts(db);
        return { ok: true, ...result };
      }),
    ),

    /** 清除示範資料（只刪【示範】租戶及其租約/銷售/租金記錄，格仔回復招租） */
    clearDemoData: adminQuery.mutation(() =>
      withDbRetry(async () => {
        const removed = await clearDemoBusiness(getDb());
        return { ok: true, removed };
      }),
    ),

    /** 重置 demo 戶口密碼（demo-owner / demo-tenant → demo1234） */
    resetDemoAccounts: adminQuery.mutation(() =>
      withDbRetry(async () => {
        assertDemoMode();
        const db = getDb();
        await ensureDemoAccounts(db);
        const { hashPassword } = await import("./password");
        const hash = await hashPassword(DEMO_OWNER.password);
        for (const acc of [DEMO_OWNER, DEMO_TENANT]) {
          await db.update(users).set({ passwordHash: hash }).where(eq(users.unionId, `local:${acc.username}`));
        }
        return { ok: true };
      }),
    ),

    // 格仔
    listGrids: staffQuery.query(() => q.listGrids()),
    createGrid: adminQuery
      .input(
        z.object({
          code: z.string().min(1, "請輸入格仔編號").max(20),
          size: z.enum(["M", "L"]),
          monthlyRent: money,
        }),
      )
      .mutation(async ({ input }) => {
        // 數字編號統一補零：24 → 024（同 001–070 標準對齊）
        const code = /^\d{1,3}$/.test(input.code.trim()) ? normalizeGridCode(input.code) : input.code.trim().toUpperCase();
        const existing = await q.findGridByCode(code);
        if (existing) throw new TRPCError({ code: "CONFLICT", message: `格仔編號 ${code} 已存在` });
        return q.createGrid({ code, size: input.size, monthlyRent: input.monthlyRent });
      }),
    updateGrid: adminQuery
      .input(
        z.object({
          id: z.number(),
          code: z.string().min(1).max(20).optional(),
          size: z.enum(["M", "L"]).optional(),
          monthlyRent: money.optional(),
          status: z.enum(["vacant", "occupied", "reserved"]).optional(),
        }),
      )
      .mutation(async ({ input }) => {
        const { id, ...data } = input;
        if (data.code) data.code = data.code.toUpperCase();
        await q.updateGrid(id, data);
        return { ok: true };
      }),
    deleteGrid: adminQuery
      .input(z.object({ id: z.number() }))
      .mutation(async ({ input }) => {
        const lease = await q.findActiveLeaseByGrid(input.id);
        if (lease) throw new TRPCError({ code: "CONFLICT", message: "此格仔有生效中嘅租約，請先終止租約" });
        await q.deleteGrid(input.id);
        return { ok: true };
      }),

    // 租戶
    listTenants: adminQuery.query(() => q.listTenants()),
    listUsers: adminQuery.query(() => q.listUsers()),
    createTenant: adminQuery
      .input(
        z.object({
          name: z.string().min(1, "請輸入租戶名稱").max(100),
          phone: z.string().max(50).optional(),
          email: z.string().max(320).optional(),
          note: z.string().optional(),
        }),
      )
      .mutation(({ input }) => q.createTenant(input)),
    updateTenant: adminQuery
      .input(
        z.object({
          id: z.number(),
          name: z.string().min(1).max(100).optional(),
          phone: z.string().max(50).optional(),
          email: z.string().max(320).optional(),
          note: z.string().optional(),
          userId: z.number().nullable().optional(),
        }),
      )
      .mutation(async ({ input }) => {
        const { id, ...data } = input;
        await q.updateTenant(id, data);
        return { ok: true };
      }),
    /** 店主批准／取消租戶嘅銷售分析（走勢圖） */
    setTenantAnalytics: adminQuery
      .input(z.object({ id: z.number(), enabled: z.boolean() }))
      .mutation(async ({ ctx, input }) => {
        const t = await q.findTenantById(input.id);
        if (!t) throw new TRPCError({ code: "NOT_FOUND", message: "搵唔到呢個租戶" });
        await getDb()
          .update(tenants)
          .set({
            analyticsEnabled: input.enabled,
            analyticsApprovedAt: input.enabled ? new Date() : null,
            analyticsApprovedBy: input.enabled ? ctx.user.id : null,
          })
          .where(eq(tenants.id, input.id));
        return { ok: true, enabled: input.enabled };
      }),
    deleteTenant: adminQuery
      .input(z.object({ id: z.number() }))
      .mutation(async ({ input }) => {
        await q.deleteTenant(input.id);
        return { ok: true };
      }),

    // 租約
    listLeases: adminQuery.query(() => q.listLeases()),
    createLease: adminQuery
      .input(
        z.object({
          gridId: z.number(),
          tenantId: z.number(),
          startDate: dateStr,
          endDate: dateStr,
          rentFreeDays: z.number().int().min(0).default(0),
          monthlyRent: money,
          deposit: money,
          note: z.string().optional(),
        }),
      )
      .mutation(async ({ input }) => {
        if (input.endDate <= input.startDate) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "結束日期必須遲過開始日期" });
        }
        // 同一格仔可以有前後腳嘅租約（續約），但日期唔可以重疊
        await assertNoOverlap(input.gridId, input.startDate, input.endDate);
        const id = await q.createLease(input);
        await q.setGridStatus(input.gridId, "occupied");
        // 之前已經匯入、日期落喺租約期間嘅銷售，自動計入呢個租戶
        const assigned = await q.assignSalesToLeases();
        return { id, assigned };
      }),
    /** 直接修改租約（日期、免租期、月租、按金、備註）；改日期會自動重新配對銷售。換格仔或租戶要終止再新增 */
    updateLease: adminQuery
      .input(
        z.object({
          id: z.number(),
          startDate: dateStr.optional(),
          endDate: dateStr.optional(),
          rentFreeDays: z.number().int().min(0).optional(),
          monthlyRent: money.optional(),
          deposit: money.optional(),
          note: z.string().optional(),
        }),
      )
      .mutation(async ({ input }) => {
        const { id, ...data } = input;
        const current = (await q.listLeases()).find((l) => l.id === id);
        if (!current) throw new TRPCError({ code: "NOT_FOUND", message: "搵唔到呢份租約" });
        // 只改其中一個日期時，同現有另一個日期比較
        const startDate = data.startDate ?? current.startDate;
        const endDate = data.endDate ?? current.endDate;
        if (endDate <= startDate) {
          throw new TRPCError({ code: "BAD_REQUEST", message: `結束日期必須遲過開始日期（而家係 ${startDate} → ${endDate}）` });
        }
        if (current.status === "active" && (data.startDate || data.endDate)) await assertNoOverlap(current.gridId, startDate, endDate, id);
        await q.updateLease(id, data);
        if (data.startDate || data.endDate) await q.unassignSalesOutsideLease(id);
        const assigned = await q.assignSalesToLeases();
        return { ok: true, assigned };
      }),
    endLease: adminQuery
      .input(z.object({ id: z.number() }))
      .mutation(async ({ input }) => {
        await q.updateLease(input.id, { status: "ended" });
        const leaseRows = await q.listLeases();
        const lease = leaseRows.find((l) => l.id === input.id);
        // 續約咗嘅格仔仲有另一份生效租約，唔好變返招租
        if (lease && !(await rq.hasOtherActiveLease(lease.gridId, lease.id))) await q.setGridStatus(lease.gridId, "vacant");
        return { ok: true };
      }),

    // 銷售
    listSales: staffQuery
      .input(
        z.object({
          from: dateStr.optional(),
          to: dateStr.optional(),
          gridId: z.number().optional(),
          tenantId: z.number().optional(),
          /** true = 只要自己輸入嘅記錄（店員「我嘅記錄」） */
          mine: z.boolean().optional(),
        }),
      )
      .query(({ ctx, input }) => {
        const { mine, ...filters } = input;
        return q.listSales({ ...filters, createdBy: mine ? ctx.user.id : undefined }, mine ? 5000 : 500);
      }),

    /** 手動重新配對：將未有租戶嘅格仔銷售按租約期間計入租戶 */
    assignSalesToLeases: adminQuery.mutation(async () => ({ assigned: await q.assignSalesToLeases() })),

    /** 全店銷售分析（走勢圖）：日／週／月總銷售 + 頭 5 位貨品，可按範圍／租戶／格仔篩 */
    shopTrend: adminQuery
      .input(
        z.object({
          granularity: z.enum(["day", "week", "month"]),
          from: dateStr,
          to: dateStr,
          scope: z.enum(["all", "grids", "direct"]).default("all"),
          tenantId: z.number().optional(),
          gridCode: z.string().regex(/^\d{3}$/).optional(),
        }),
      )
      .query(async ({ input }) => {
        if (input.from > input.to) throw new TRPCError({ code: "BAD_REQUEST", message: "開始日期唔可以遲過結束日期" });
        const days = (Date.parse(input.to) - Date.parse(input.from)) / 86400000;
        const cap = { day: 186, week: 3 * 366, month: 10 * 366 }[input.granularity];
        if (days > cap) throw new TRPCError({ code: "BAD_REQUEST", message: "期間太長，請揀較粗嘅時段（週／月）" });
        const grid = input.gridCode ? await q.findGridByCode(input.gridCode) : null;
        if (input.gridCode && !grid) throw new TRPCError({ code: "NOT_FOUND", message: `搵唔到格仔 ${input.gridCode}` });
        return q.shopTrend(input.granularity, input.from, input.to, { scope: input.scope, tenantId: input.tenantId, gridId: grid?.id });
      }),
    salesDateRange: adminQuery.query(() => q.salesDateRange()),

    /** 全店銷售排行：期間內銷量最多嘅貨品，同各類別（店主喺商品 SEO 設定）入面最好賣嘅貨品；同走勢圖用同一套範圍篩選 */
    productRanking: adminQuery
      .input(
        z.object({
          from: dateStr,
          to: dateStr,
          scope: z.enum(["all", "grids", "direct"]).default("all"),
          tenantId: z.number().optional(),
          gridCode: z.string().regex(/^\d{3}$/).optional(),
        }),
      )
      .query(async ({ input }) => {
        if (input.from > input.to) throw new TRPCError({ code: "BAD_REQUEST", message: "開始日期唔可以遲過結束日期" });
        const grid = input.gridCode ? await q.findGridByCode(input.gridCode) : null;
        if (input.gridCode && !grid) throw new TRPCError({ code: "NOT_FOUND", message: `搵唔到格仔 ${input.gridCode}` });
        const totals = await q.shopProductTotals(input.from, input.to, { scope: input.scope, tenantId: input.tenantId, gridId: grid?.id });
        return { from: input.from, to: input.to, ...rankProducts(totals) };
      }),

    /** 租戶銷售情況：按租戶（或未有租約嘅格仔）統計期間銷售，同上一段期間比較 */
    tenantSalesReport: adminQuery
      .input(z.object({ from: dateStr, to: dateStr }))
      .query(({ input }) => {
        if (input.from > input.to) throw new TRPCError({ code: "BAD_REQUEST", message: "開始日期唔可以遲過結束日期" });
        return q.tenantSalesReport(input.from, input.to);
      }),

    /** 週結報表（星期一至日）；唔輸入就用今個星期 */
    weeklyReport: staffQuery
      .input(z.object({ weekStart: dateStr.optional() }))
      .query(({ input }) => {
        let start = input.weekStart;
        if (!start) {
          const d = new Date();
          const dow = (d.getDay() + 6) % 7; // 星期一 = 0
          d.setDate(d.getDate() - dow);
          start = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        }
        return q.weeklyReport(start);
      }),
    /** 店員／店主記錄銷售；gridId 留空 = 店舖直銷（唔計入任何格仔） */
    createSale: staffQuery
      .input(
        z.object({
          gridId: z.number().nullish(),
          saleDate: dateStr,
          saleTime: timeStr.optional(),
          productName: z.string().min(1, "請輸入貨品名稱").max(200),
          quantity: z.number().int().min(1, "數量最少為 1"),
          unitPrice: money,
          note: z.string().optional(),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        // 店舖直銷：唔使租約
        if (input.gridId == null) {
          const total0 = (input.quantity * Number(input.unitPrice)).toFixed(2);
          return q.createSale({
            gridId: null,
            tenantId: null,
            saleDate: input.saleDate,
            saleTime: input.saleTime,
            productName: input.productName,
            quantity: input.quantity,
            unitPrice: input.unitPrice,
            totalAmount: total0,
            note: input.note ? `店舖直銷 · ${input.note}` : "店舖直銷",
            createdBy: ctx.user.id,
          });
        }
        const lease = await q.findActiveLeaseByGrid(input.gridId, input.saleDate);
        if (!lease) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "此格仔冇生效中嘅租約，未能記錄銷售" });
        }
        const total = (input.quantity * Number(input.unitPrice)).toFixed(2);
        return q.createSale({
          gridId: input.gridId,
          tenantId: lease.tenantId,
          saleDate: input.saleDate,
          saleTime: input.saleTime,
          productName: input.productName,
          quantity: input.quantity,
          unitPrice: input.unitPrice,
          totalAmount: total,
          note: input.note,
          createdBy: ctx.user.id,
        });
      }),
    /** 店員只可以改自己建立嘅記錄；店主可以改任何記錄 */
    updateSale: staffQuery
      .input(
        z.object({
          id: z.number(),
          saleDate: dateStr.optional(),
          saleTime: timeStr.nullish(),
          productName: z.string().min(1).max(200).optional(),
          quantity: z.number().int().min(1).optional(),
          unitPrice: money.optional(),
          note: z.string().optional(),
          /** 隱藏：租客頁面唔顯示呢條記錄（只限店主） */
          hidden: z.boolean().optional(),
          /** 改格仔（null = 店舖直銷）；租戶會按銷售日期落喺邊份租約自動重新計 */
          gridId: z.number().int().positive().nullable().optional(),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        const { id, ...data } = input;
        const sale = await assertSaleEditable(id, ctx.user);
        if (data.hidden !== undefined && ctx.user.role !== "admin") {
          throw new TRPCError({ code: "FORBIDDEN", message: "只有店主可以隱藏／取消隱藏銷售記錄" });
        }
        const patch: Parameters<typeof q.updateSale>[1] = { ...data };
        if (data.quantity !== undefined && data.unitPrice !== undefined) {
          patch.totalAmount = (data.quantity * Number(data.unitPrice)).toFixed(2);
        }
        const tenant = await reassignSaleTenant(sale, data.gridId, data.saleDate);
        Object.assign(patch, tenant.patch);
        await q.updateSale(id, patch);
        return { ok: true, tenantName: tenant.tenantName };
      }),
    deleteSale: staffQuery
      .input(z.object({ id: z.number() }))
      .mutation(async ({ ctx, input }) => {
        await assertSaleEditable(input.id, ctx.user);
        await q.deleteSale(input.id);
        return { ok: true };
      }),

    // 租金／按金
    listRent: adminQuery
      .input(z.object({ month: monthStr.optional(), status: z.enum(["unpaid", "paid"]).optional() }))
      .query(({ input }) => q.listRentRecords(input)),
    /** 為某月份批量開立所有生效租約嘅租金單（已存在則略過） */
    generateMonthRent: adminQuery
      .input(z.object({ month: monthStr }))
      .mutation(async ({ input }) => {
        const all = await q.listLeases();
        const active = all.filter((l) => l.status === "active");
        let created = 0;
        let skipped = 0;
        let outside = 0;
        let free = 0;
        for (const lease of active) {
          // 只開租約期內、要收租嘅月份；整月免租嘅月份唔使開單
          const kind = leaseMonthKind(lease, input.month);
          if (kind === "outside") {
            outside += 1;
            continue;
          }
          if (kind === "free") {
            free += 1;
            continue;
          }
          const existing = await q.findRentRecord(lease.id, input.month, "rent");
          if (existing) {
            skipped += 1;
            continue;
          }
          await q.createRentRecord({
            leaseId: lease.id,
            gridId: lease.gridId,
            tenantId: lease.tenantId,
            month: input.month,
            type: "rent",
            amount: String(lease.monthlyRent),
          });
          created += 1;
        }
        return { created, skipped, outside, free };
      }),
    createRentRecord: adminQuery
      .input(
        z.object({
          leaseId: z.number(),
          month: monthStr,
          type: z.enum(["rent", "deposit"]),
          amount: money,
          note: z.string().optional(),
        }),
      )
      .mutation(async ({ input }) => {
        const all = await q.listLeases();
        const lease = all.find((l) => l.id === input.leaseId);
        if (!lease) throw new TRPCError({ code: "NOT_FOUND", message: "搵唔到租約" });
        const existing = await q.findRentRecord(input.leaseId, input.month, input.type);
        if (existing && input.type === "rent") {
          throw new TRPCError({ code: "CONFLICT", message: "此租約該月份嘅租金記錄已存在" });
        }
        return q.createRentRecord({
          leaseId: input.leaseId,
          gridId: lease.gridId,
          tenantId: lease.tenantId,
          month: input.month,
          type: input.type,
          amount: input.amount,
          note: input.note,
        });
      }),
    /** 租約管理：每份租約喺租約期內逐月嘅租金確認狀況同數目（已確認／未收／未開單／免租） */
    leaseRentOverview: adminQuery.query(async () => {
      const [allLeases, records] = await Promise.all([q.listLeases(), q.listRentRecordsForLeases()]);
      const byLease = new Map<number, RentRecordLite[]>();
      for (const r of records) byLease.set(r.leaseId, [...(byLease.get(r.leaseId) ?? []), r]);
      const currentMonth = hkMonthOf(new Date());
      return {
        currentMonth,
        items: allLeases.map((l) => ({ leaseId: l.id, ...buildRentSchedule(l, byLease.get(l.id) ?? [], currentMonth) })),
      };
    }),
    /** 確認某份租約某個月嘅租金已收：未開單就先開單（金額用租約月租）再標記已收；已經係已收就唔改收款日 */
    confirmLeaseMonth: adminQuery
      .input(z.object({ leaseId: z.number(), month: monthStr, paidAt: dateStr.optional() }))
      .mutation(async ({ input }) => {
        const lease = (await q.listLeases()).find((l) => l.id === input.leaseId);
        if (!lease) throw new TRPCError({ code: "NOT_FOUND", message: "搵唔到租約" });
        if (!monthsOfLease(lease.startDate, lease.endDate).includes(input.month)) {
          throw new TRPCError({ code: "BAD_REQUEST", message: `${input.month} 唔喺租約期內（${lease.startDate} 至 ${lease.endDate}）` });
        }
        const existing = await q.findRentRecord(lease.id, input.month, "rent");
        if (existing?.status === "paid") return { ok: true as const, created: false };
        const id =
          existing?.id ??
          (await q.createRentRecord({
            leaseId: lease.id,
            gridId: lease.gridId,
            tenantId: lease.tenantId,
            month: input.month,
            type: "rent",
            amount: String(lease.monthlyRent),
          }));
        await q.markRentPaid(id, input.paidAt ?? hkDateOf(new Date()));
        return { ok: true as const, created: !existing };
      }),
    // ─── 租戶月結單（揀租戶 + 月份 → 每格銷售／payroll／租金／payback；核對後確認存低） ───
    /** 預覽：實時計；已經確認過就連同存低嘅月結單（凍結）一齊回傳，並提示確認之後數字有冇變 */
    statementPreview: adminQuery
      .input(z.object({ tenantId: z.number(), month: monthStr }))
      .query(async ({ input }) => {
        const tenant = await q.findTenantById(input.tenantId);
        if (!tenant) throw new TRPCError({ code: "NOT_FOUND", message: "搵唔到租戶" });
        const live = await computeStatement(input.tenantId, input.month);
        const saved = await q.findStatement(input.tenantId, input.month);
        const confirmed = saved && {
          id: saved.id,
          tenantName: saved.tenantName,
          confirmedAt: saved.confirmedAt,
          payrollRate: Number(saved.payrollRate),
          lines: parseStatementLines(saved.lines),
          totals: { sales: Number(saved.totalSales), payroll: Number(saved.totalPayroll), rent: Number(saved.totalRent), payback: Number(saved.totalPayback) },
        };
        return {
          tenantName: tenant.name,
          month: input.month,
          payrollRate: PAYROLL_RATE_PERCENT,
          live,
          confirmed,
          /** 確認之後，實時計出嚟嘅數同存低嗰份唔同（例如之後補錄、改咗銷售） */
          changedSince: confirmed ? !sameStatement(confirmed, live) : false,
        };
      }),
    /** 確認月結單：伺服器重新計一次先存（唔信前端傳嘅數），存咗就凍結；同一租戶同一月份只可以有一張 */
    confirmStatement: adminQuery
      .input(z.object({ tenantId: z.number(), month: monthStr }))
      .mutation(async ({ ctx, input }) => {
        const tenant = await q.findTenantById(input.tenantId);
        if (!tenant) throw new TRPCError({ code: "NOT_FOUND", message: "搵唔到租戶" });
        if (input.month > hkMonthOf(new Date())) throw new TRPCError({ code: "BAD_REQUEST", message: "未到嘅月份唔可以確認月結單" });
        if (await q.findStatement(input.tenantId, input.month)) {
          throw new TRPCError({ code: "CONFLICT", message: `${tenant.name} ${input.month} 已經確認過月結單；要重新計就要先撤銷` });
        }
        const live = await computeStatement(input.tenantId, input.month);
        if (live.lines.length === 0) throw new TRPCError({ code: "BAD_REQUEST", message: `${tenant.name} ${input.month} 冇可以結算嘅格仔（冇銷售，亦冇生效租約）` });
        try {
          const id = await q.insertStatement({
            tenantId: tenant.id,
            tenantName: tenant.name,
            month: input.month,
            payrollRate: PAYROLL_RATE_PERCENT.toFixed(2),
            lines: JSON.stringify(live.lines),
            totalSales: live.totals.sales.toFixed(2),
            totalPayroll: live.totals.payroll.toFixed(2),
            totalRent: live.totals.rent.toFixed(2),
            totalPayback: live.totals.payback.toFixed(2),
            confirmedBy: ctx.user.id,
          });
          return { id, totals: live.totals };
        } catch (e) {
          // 兩個視窗同時確認：唯一索引會擋住第二張
          if (rootCause(e).includes("statement_tenant_month_uq")) {
            throw new TRPCError({ code: "CONFLICT", message: `${tenant.name} ${input.month} 已經確認過月結單` });
          }
          throw e;
        }
      }),
    /** 撤銷已確認嘅月結單（例如確認咗先發覺銷售未匯入齊）；撤銷後可以重新核對再確認 */
    deleteStatement: adminQuery
      .input(z.object({ id: z.number() }))
      .mutation(async ({ input }) => {
        await q.deleteStatement(input.id);
        return { ok: true as const };
      }),
    /** 已確認月結單列表（每個租戶每月 payback 總數），可以按租戶篩 */
    listStatements: adminQuery
      .input(z.object({ tenantId: z.number().optional() }))
      .query(({ input }) => q.listStatements(input)),
    markRentPaid: adminQuery
      .input(z.object({ id: z.number(), paidAt: dateStr.optional() }))
      .mutation(async ({ input }) => {
        await q.markRentPaid(input.id, input.paidAt ?? new Date().toISOString().slice(0, 10));
        return { ok: true };
      }),
    markRentUnpaid: adminQuery
      .input(z.object({ id: z.number() }))
      .mutation(async ({ input }) => {
        await q.markRentUnpaid(input.id);
        return { ok: true };
      }),
    deleteRentRecord: adminQuery
      .input(z.object({ id: z.number() }))
      .mutation(async ({ input }) => {
        await q.deleteRentRecord(input.id);
        return { ok: true };
      }),

    // ─── CSV 匯入／匯出 ──────────────────────────────────────

    exportCsv: adminQuery
      .input(z.object({ dataset: z.enum(["sales", "grids", "leases", "rent", "tenants"]) }))
      .mutation(async ({ input }) => {
        switch (input.dataset) {
          case "sales": {
            const rows = await q.listSales({}, 10000);
            const csv = toCsv(
              ["saleDate", "saleTime", "gridCode", "tenantName", "productName", "quantity", "unitPrice", "totalAmount", "note"],
              rows.map((r) => [
                r.saleDate,
                r.saleTime ?? "",
                r.gridCode ?? "店舖直銷",
                r.tenantName ?? "",
                r.productName,
                r.quantity,
                r.unitPrice,
                r.totalAmount,
                r.note,
              ]),
            );
            return { filename: "sales.csv", csv };
          }
          case "grids": {
            const rows = await q.listGrids();
            const csv = toCsv(
              ["code", "size", "monthlyRent", "status"],
              rows.map((r) => [r.code, r.size, r.monthlyRent, r.status]),
            );
            return { filename: "grids.csv", csv };
          }
          case "leases": {
            const rows = await q.listLeases();
            const csv = toCsv(
              ["gridCode", "tenantName", "startDate", "endDate", "rentFreeDays", "monthlyRent", "deposit", "status", "note"],
              rows.map((r) => [r.gridCode, r.tenantName, r.startDate, r.endDate, r.rentFreeDays, r.monthlyRent, r.deposit, r.status, r.note]),
            );
            return { filename: "leases.csv", csv };
          }
          case "rent": {
            const rows = await q.listRentRecords();
            const csv = toCsv(
              ["month", "type", "gridCode", "tenantName", "amount", "status", "paidAt", "note"],
              rows.map((r) => [r.month, r.type, r.gridCode, r.tenantName, r.amount, r.status, r.paidAt, r.note]),
            );
            return { filename: "rent_records.csv", csv };
          }
          case "tenants": {
            const rows = await q.listTenants();
            const csv = toCsv(
              ["name", "phone", "email", "note"],
              rows.map((r) => [r.name, r.phone, r.email, r.note]),
            );
            return { filename: "tenants.csv", csv };
          }
        }
      }),

    /**
     * 匯入銷售 CSV（v2 標準格式）：交易日期,交易時間,格仔編號,商品名稱,數量,單價,備註
     * 格仔編號留空 = 店舖直銷（唔計入任何格仔）；銷售金額 = 數量 × 單價，系統自動計
     */
    importSales: staffQuery
      .input(
        z.object({
          rows: z
            .array(
              z.object({
                saleDate: z.string(),
                saleTime: z.string().optional(),
                gridCode: z.string(),
                productName: z.string(),
                quantity: z.string(),
                unitPrice: z.string(),
                note: z.string().optional(),
              }),
            )
            .max(2000, "每次最多匯入 2000 行"),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        const errors: { row: number; message: string }[] = [];
        let inserted = 0;
        let directCount = 0;
        for (let i = 0; i < input.rows.length; i++) {
          const r = input.rows[i];
          const rowNo = i + 2; // 計及標題行
          if (!/^\d{4}-\d{2}-\d{2}$/.test(r.saleDate)) {
            errors.push({ row: rowNo, message: `日期格式錯誤：${r.saleDate}` });
            continue;
          }
          const time = (r.saleTime ?? "").trim();
          if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
            errors.push({ row: rowNo, message: `時間格式錯誤：${time}（須為 HH:MM）` });
            continue;
          }
          const qty = parseInt(r.quantity, 10);
          const price = Number(r.unitPrice);
          if (!r.productName.trim()) {
            errors.push({ row: rowNo, message: "貨品名稱空白" });
            continue;
          }
          if (!Number.isFinite(qty) || qty < 1) {
            errors.push({ row: rowNo, message: `數量錯誤：${r.quantity}` });
            continue;
          }
          if (!Number.isFinite(price) || price < 0) {
            errors.push({ row: rowNo, message: `單價錯誤：${r.unitPrice}` });
            continue;
          }
          const rawCode = r.gridCode.trim();
          // 格仔編號留空 = 店舖直銷
          if (!rawCode) {
            await q.createSale({
              gridId: null,
              tenantId: null,
              saleDate: r.saleDate,
              saleTime: time || null,
              productName: r.productName.trim(),
              quantity: qty,
              unitPrice: price.toFixed(2),
              totalAmount: (qty * price).toFixed(2),
              note: r.note?.trim() ? `店舖直銷 · ${r.note.trim()}` : "店舖直銷",
              createdBy: ctx.user.id,
            });
            inserted += 1;
            directCount += 1;
            continue;
          }
          const code = normalizeGridCode(rawCode);
          const grid = await q.findGridByCode(code);
          if (!grid) {
            errors.push({ row: rowNo, message: `搵唔到格仔：${rawCode}（編號 001–070，留空 = 店舖直銷）` });
            continue;
          }
          const lease = await q.findActiveLeaseByGrid(grid.id, r.saleDate);
          if (!lease) {
            errors.push({ row: rowNo, message: `格仔 ${grid.code} 冇生效中嘅租約` });
            continue;
          }
          await q.createSale({
            gridId: grid.id,
            tenantId: lease.tenantId,
            saleDate: r.saleDate,
            saleTime: time || null,
            productName: r.productName.trim(),
            quantity: qty,
            unitPrice: price.toFixed(2),
            totalAmount: (qty * price).toFixed(2),
            note: r.note?.trim() || undefined,
            createdBy: ctx.user.id,
          });
          inserted += 1;
        }
        if (inserted > 0) await q.assignSalesToLeases();
        return { inserted, directCount, errors };
      }),

    /**
     * 匯入 POS「商品銷售_明細」CSV（Day Day New 格式）
     * 格式：第 1 行標題（含日期範圍）、第 2 行記錄數、第 3 行欄位名、之後數據、最後「合計」行
     * 欄位：行號,商品編號,商品名稱,規格,數量,銷售金額,商品分類,...
     * 由於原檔冇每日日期亦冇格號，全部記錄會掛落 admin 揀定嘅格仔 + 指定日期
     */
    /**
     * 匯入 POS「商品銷售_明細」CSV（Day Day New 收銀機原檔，唔使改格式）：
     * - 標題行「日期 2026-07-01 10-00-00至2026-07-31 10-00-00」→ 銷售期間
     * - 「商品分類」係「NN格」→ 計入格仔 0NN（有生效租約就計入該租戶）；其他分類 → 店舖直銷
     * - 「格仔租金」分類（租金／按金）唔係銷售，自動略過
     * - 「合計」行略過；單價 = 銷售金額 ÷ 數量
     * - 同一期間嘅檔案只可以匯入一次（防止重複計數）
     */
    importPosSales: staffQuery
      .input(
        z.object({
          saleDate: dateStr,
          csvText: z.string().min(1, "CSV 內容為空").max(4_000_000, "檔案太大（上限 4MB）"),
          dryRun: z.boolean().default(false),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        const parsed = parsePosCsv(input.csvText);
        if ("error" in parsed) throw new TRPCError({ code: "BAD_REQUEST", message: parsed.error });
        const { period, items, errors, skippedRent } = parsed;

        // 格仔 + 生效租約
        const grids = await q.listGrids();
        const gridByCode = new Map(grids.map((g) => [g.code, g]));
        const leaseByGrid = new Map<number, Awaited<ReturnType<typeof q.findActiveLeaseByGrid>>>();
        const warnings: string[] = [];
        const rows: Parameters<typeof q.createSalesBatch>[0] = [];
        const byGrid = new Map<string, { qty: number; amount: number; count: number; tenantName: string | null }>();
        let directCount = 0;

        for (const it of items) {
          let gridId: number | null = null;
          let tenantId: number | null = null;
          let gridCode: string | null = null;
          if (it.gridCode) {
            const g = gridByCode.get(it.gridCode);
            if (!g) {
              errors.push({ row: it.row, message: `商品分類「${it.category}」對應嘅格仔 ${it.gridCode} 唔存在` });
              continue;
            }
            if (!leaseByGrid.has(g.id)) leaseByGrid.set(g.id, await q.findActiveLeaseByGrid(g.id, input.saleDate));
            const lease = leaseByGrid.get(g.id);
            gridId = g.id;
            gridCode = g.code;
            // 只有記帳日期落喺租約期間先計入租戶（匯入舊資料時唔會錯計入新租戶）
            tenantId = lease && input.saleDate >= lease.startDate && input.saleDate <= lease.endDate ? lease.tenantId : null;
          } else {
            directCount++;
          }
          rows.push({
            gridId,
            tenantId,
            saleDate: input.saleDate,
            productName: it.name,
            quantity: it.qty,
            unitPrice: it.unitPrice,
            totalAmount: it.amount,
            note: it.note,
            createdBy: ctx.user.id,
          });
          const key = gridCode ?? "店舖直銷";
          const agg = byGrid.get(key) ?? { qty: 0, amount: 0, count: 0, tenantName: null };
          agg.qty += it.qty;
          agg.amount += Number(it.amount);
          agg.count += 1;
          byGrid.set(key, agg);
        }

        // 租戶名 + 未有租約警告
        const tenantIds = [...new Set(rows.map((r) => r.tenantId).filter((x): x is number => x != null))];
        const tenantNames = new Map<number, string>();
        for (const id of tenantIds) tenantNames.set(id, (await q.findTenantById(id))?.name ?? "");
        for (const [code, agg] of byGrid) {
          if (code === "店舖直銷") continue;
          const r = rows.find((x) => x.gridId === gridByCode.get(code)?.id);
          agg.tenantName = r?.tenantId ? tenantNames.get(r.tenantId) ?? null : null;
          if (!r?.tenantId) warnings.push(`格仔 ${code} 喺 ${input.saleDate} 未有租約：${agg.count} 筆會先記錄喺格仔；之後建立涵蓋呢個日期嘅租約就會自動計入租戶`);
        }

        // 防止重複匯入同一期間
        const sourceTag = period ? `POS ${period.start}~${period.end}` : null;
        if (sourceTag && (await q.countSalesWithNotePrefix(`[${sourceTag}]`)) > 0) {
          throw new TRPCError({
            code: "CONFLICT",
            message: `${period!.start} 至 ${period!.end} 嘅 POS 檔已經匯入過。如要重新匯入，請先喺銷售記錄刪除舊資料`,
          });
        }
        if (sourceTag) for (const r of rows) r.note = `[${sourceTag}] ${r.note}`;

        const summary = {
          period,
          saleDate: input.saleDate,
          count: rows.length,
          directCount,
          skippedRent,
          totalQty: rows.reduce((a, r) => a + r.quantity, 0),
          totalAmount: rows.reduce((a, r) => a + Number(r.totalAmount), 0).toFixed(2),
          byGrid: [...byGrid.entries()]
            .map(([code, a]) => ({ code, tenantName: a.tenantName, count: a.count, qty: a.qty, amount: a.amount.toFixed(2) }))
            .sort((a, b) => (a.code === "店舖直銷" ? 1 : b.code === "店舖直銷" ? -1 : a.code.localeCompare(b.code))),
          warnings,
          errors,
        };
        if (input.dryRun) return { ...summary, inserted: 0 };
        await q.createSalesBatch(rows);
        // 用已完結租約都配對埋（例如匯入舊月份，當時格仔由另一個租戶租用）
        await q.assignSalesToLeases();
        return { ...summary, inserted: rows.length };
      }),

    /** 匯入格仔 CSV：欄位 code,size,monthlyRent */
    importGrids: adminQuery
      .input(
        z.object({
          rows: z
            .array(z.object({ code: z.string(), size: z.string(), monthlyRent: z.string() }))
            .max(1000, "每次最多匯入 1000 行"),
        }),
      )
      .mutation(async ({ input }) => {
        const errors: { row: number; message: string }[] = [];
        let inserted = 0;
        for (let i = 0; i < input.rows.length; i++) {
          const r = input.rows[i];
          const rowNo = i + 2;
          const code = r.code.trim().toUpperCase();
          const size = r.size.trim().toUpperCase();
          const rent = Number(r.monthlyRent);
          if (!code) {
            errors.push({ row: rowNo, message: "格仔編號空白" });
            continue;
          }
          if (!["M", "L"].includes(size)) {
            errors.push({ row: rowNo, message: `尺寸須為 M/L：${r.size}` });
            continue;
          }
          if (!Number.isFinite(rent) || rent < 0) {
            errors.push({ row: rowNo, message: `租金錯誤：${r.monthlyRent}` });
            continue;
          }
          const existing = await q.findGridByCode(code);
          if (existing) {
            errors.push({ row: rowNo, message: `格仔編號 ${code} 已存在` });
            continue;
          }
          await q.createGrid({ code, size: size as "M" | "L", monthlyRent: rent.toFixed(2) });
          inserted += 1;
        }
        return { inserted, errors };
      }),
  }),
});
